// ============ 诊断：JS 成功执行，隐藏加载横幅 ============
(function() {
  var banner = document.getElementById('jsStatus');
  if (banner) {
    banner.style.background = '#f6ffed';
    banner.style.borderColor = '#52c41a';
    banner.style.color = '#389e0d';
    banner.textContent = '✅ 系统加载成功';
    setTimeout(function() { banner.style.display = 'none'; }, 1500);
  }
})();

// ============ Supabase 共享数据库配置 ============
const SB_URL = 'https://lueiutiymiwtyunafdme.supabase.co';
const SB_KEY = 'sb_publishable_BESDmP0-gtmuNBUUV421xA_yNwxi3g8';
const SB_TABLE = 'pending_questions';

async function sbAPI(path, options = {}) {
  try {
    const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
      ...options,
      headers: {
        'apikey': SB_KEY,
        'Authorization': `Bearer ${SB_KEY}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    if (!res.ok) throw new Error(`Supabase ${res.status}`);
    return res.json();
  } catch(e) {
    console.warn('Supabase:', e.message);
    return null;
  }
}

// ============ 待确认问题自动标记系统 ============
const UNCERTAINTY_MARKERS = ['★', '未明确', '原文缺失', '待确认', '疑为笔误', '原文未明确', '内容为空', '具体范围', '具体数字', '暂不准入', '原文显示'];

// ============ localStorage 内存兜底 ============
let _memStore = {};
const _useMem = (function() {
  try { localStorage.setItem('_rc_test', '1'); localStorage.removeItem('_rc_test'); return false; }
  catch(e) { return true; }
})();

async function loadPending() {
  // 1. 尝试 Supabase
  try {
    const data = await sbAPI(`${SB_TABLE}?select=*&order=created_at.desc`);
    if (data && data.length >= 0) {
      return data.map(row => ({
        id: row.id,
        product: row.product || '',
        query: row.question || '',
        topic: (row.data && row.data.topic) || '',
        reasons: (row.data && row.data.reasons) || [],
        answerSnippet: (row.data && row.data.answerSnippet) || '',
        dupKey: (row.data && row.data.dupKey) || '',
        solved: row.solved || false,
        time: row.created_at || '',
        timestamp: row.created_at ? new Date(row.created_at).getTime() : Date.now()
      }));
    }
  } catch(e) {}
  // 2. 降级到 localStorage
  try {
    if (_useMem) return JSON.parse(_memStore['rc_pending_questions'] || '[]');
    return JSON.parse(localStorage.getItem('rc_pending_questions') || '[]');
  } catch(e) { return []; }
}

async function addPendingToList(item) {
  // 写入 Supabase
  try {
    await sbAPI(SB_TABLE, {
      method: 'POST',
      body: JSON.stringify({
        question: item.query,
        product: item.product,
        solved: item.solved || false,
        data: { topic: item.topic, reasons: item.reasons, answerSnippet: item.answerSnippet, dupKey: item.dupKey, timestamp: item.timestamp }
      })
    });
  } catch(e) {}
  // 同步写入 localStorage 兜底
  try {
    const pending = _useMem ? JSON.parse(_memStore['rc_pending_questions'] || '[]') : JSON.parse(localStorage.getItem('rc_pending_questions') || '[]');
    pending.unshift(item);
    const str = JSON.stringify(pending);
    if (_useMem) _memStore['rc_pending_questions'] = str;
    else localStorage.setItem('rc_pending_questions', str);
  } catch(e) {}
  updatePendingBadge();
}

async function updatePendingBadge() {
  const pending = await loadPending();
  const count = pending.filter(p => !p.solved).length;
  const badge = document.getElementById('pendingCount');
  if (badge) badge.textContent = count;
  const stats = document.getElementById('pendingStats');
  if (stats) stats.textContent = `共 ${pending.length} 条，${count} 条待处理`;
}

function detectUncertainty(answerText, knowledgeField) {
  // 检测回答文本中是否有不确定性标记
  const reasons = [];
  for (const marker of UNCERTAINTY_MARKERS) {
    if (answerText.includes(marker)) {
      let reason = '';
      if (marker === '★') reason = '被标记为不确定数据';
      else if (marker === '未明确' || marker === '原文未明确') reason = '大纲中未明确该规则';
      else if (marker === '原文缺失') reason = '原文数据缺失';
      else if (marker === '待确认') reason = '内容需要确认';
      else if (marker === '疑为笔误') reason = '疑似原文笔误';
      else if (marker === '内容为空') reason = '原文条款存在但内容为空';
      else reason = '存在不确定性';
      reasons.push(reason);
    }
  }
  // 去重
  return [...new Set(reasons)];
}

async function autoFlagIfUncertain(product, query, answerText, topic) {
  const reasons = detectUncertainty(answerText);
  if (reasons.length === 0) return;
  
  const pending = await loadPending();
  // 去重：相同产品和问题的避免重复记录
  const dupKey = `${product || '跨产品'}|${query}`;
  const exists = pending.find(p => p.dupKey === dupKey && !p.solved);
  if (exists) return; // 已有未解决的相同记录
  
  addPendingToList({
    id: Date.now(),
    product: product || '跨产品',
    query: query,
    topic: topic || '未分类',
    reasons: reasons,
    answerSnippet: answerText.substring(0, 300),
    dupKey: dupKey,
    solved: false,
    time: new Date().toLocaleString('zh-CN'),
    timestamp: Date.now()
  });
}

// 检查结构化数据字段本身是否包含不确定性
function checkFieldUncertainty(value) {
  if (!value) return false;
  return UNCERTAINTY_MARKERS.some(m => value.includes(m));
}

// ============ 结构化知识库 ============
const knowledgeBase = {
  "易生小贷": {
    fullName: "易生小贷产品大纲（2026.3.11）",
    productType: "个人乘用车辆抵押贷款",
    amount: "2-80万元",
    term: "未明确（参考行业标准≤48期）",
    rate: "未明确",
    ltv: "京牌(非京B)燃油车≤评估价+8万且≤评估价1.5倍；沪牌非沪C燃油车≤评估价+8万且≤评估价1.5倍；其他城市≤评估价90%",
    valuation: "车300「车况优秀的个人交易价下限」",
    age: "20-60周岁（对日）",
    regions: "香港、澳门、台湾暂不准入",
    phone: "本人实名制，入网不满6个月可提供实际使用满6个月证明",
    contact: "第一联系人已婚必须为配偶，未婚/离异必须为直系亲属（预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹）",
    zhixi: "直系亲属认可：配偶、父母、子女（车辆持有时长过户、驾照、商业险被保人适用）",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "限借款人本人或其直系亲属驾照",
    industryBlacklist: "A.公检法司/武警/部队在职；B.黄赌毒/博彩；C.贷款中介/地下钱庄/助贷同业/车商；D.高危职业(潜水、跳伞、蹦极、杂技、海员、下井矿工、私家侦探、保镖)；E.记者/新闻传媒；F.在校学生",
    residence: "天津常驻认定：天津身份证/天津车牌/天津工作社保公积金/天津开办公司或个体户/本地居住证明/日常生活缴费/近6月银行流水体现天津消费（七选一）",
    credit: {
      white: "不接受征信白户",
      bad: "呆账/冻结/止付/核销/担保代偿/以资抵债→拒绝；五级分类次级/可疑/损失→拒绝；近24月无4、近12月无3、近6月无2、近12月无连6",
      current: "贷款当前无逾期；信用卡逾期≤1000元需提供还款凭证",
      query: "1个月＜18次，3个月＜30次（贷款审批+信用卡审批）",
      debt: "未明确"
    },
    other: "无犯罪/在逃/吸毒；无失信/被执行/限高/限出境；无在途案件；非网贷/反欺诈/反洗钱黑名单；借贷纠纷：3年内被告不做，3年外被告需结合征信授信情况判断",
    vehicle: {
      ownership: "车辆须在借款人本人名下",
      fuel: "非营运燃油乘用车7座及以下；7座以上准入特定高端品牌（丰田酷路泽、雷克萨斯LX570、奔驰威霆）",
      newEnergy: "非纯电新能源7座以下（油电混动/插电混动/增程）；纯电仅新车落地价≥10万、市场主流品牌",
      banned: "商用车/营运车/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道",
      fuelAge: "车龄≤12年（不含贷款年限），里程≤20万公里",
      evAge: "车龄≤6年（不含贷款年限），里程≤10万公里",
      minAge: "车龄超8年，评估值不得低于5万",
      holdTime: "车辆持有1个月以上（直系亲属过户除外）；企业公户转法定代表人，公户+法人持有时长合计≥3个月；京沪牌不限持有时间（沪C除外）",
      inspection: "近12个月完成年检；违章一次性扣12分需放款前清分",
      insurance: "放款≤50万：交强险；放款＞50万：交强险+商业险（车损+三者50万+不计免赔）；保单覆盖贷款前1个月；商业险被保人本人或直系亲属",
      transferCount: "未明确",
      releaseMortgage: "未明确"
    },
    income: "贷款额＞20万需提供收入证明；认定：房产证明/半年社保公积金/半年收入证明+工资流水/近半年银行流水",
    materials: "三证一单（身份证、驾驶证、行驶证、保险单）+ 常住地认定 + 直系认定材料"
  },

  "中关村": {
    fullName: "中关村银行-惠车贷消费(龙金数科)（2026.2.5取消大牌加成）",
    productType: "个人消费贷（惠车贷消费）",
    amount: "2-30万元",
    term: "12/24/36/48期，宽限期3天",
    rate: "对客利率≤24%，罚息利率=正常利率上浮50%",
    ltv: "燃油车8成，非燃油车6成；北京上海大牌加成政策暂时取消（不再享有+8万）",
    valuation: "车300/精真估优秀车况车商零售价（取低值）",
    age: "23-55周岁",
    regions: "香港、澳门、台湾及外籍暂不准入",
    phone: "必须客户本人实名认证且入网时长＞6个月",
    contact: "预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹",
    zhixi: "直系亲属认可：配偶、父母、子女、亲兄弟姐妹（兄弟姐妹关系证明只认可同一户口本；父母子女关系证明认可同一户口本及出生证明）",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "限借款人本人或其直系亲属驾照（父母、子女、兄弟姐妹）",
    industryBlacklist: "1.公检法司/武警/部队在职；2.黄赌毒/博彩；3.贷款中介/地下钱庄/助贷同业/车商；4.高危职业；5.记者/新闻传媒；6.在校学生",
    residence: "不接受三非客户；常住认定（认可直系亲属材料）：本地户籍/半年以上房产(5选1)/本地公积金社保打卡工资6个月+/本地企业半年+/居住证满一年/近一年网购外卖订单/本地手机号半年+",
    credit: {
      white: "征信白户拒绝",
      bad: "五级分类关注/次级/可疑/损失不准入；历史以资抵债/呆账/结束等非正常结清；近24/12/6无4/3/2及以上",
      current: "信用卡当前逾期≤1000元可做（贷款当前无逾期，账户状态正常）；贷记卡呆账/司法追偿/止付不准入",
      query: "近3个月审批查询＜30次",
      debt: "当前未结清保证/信用贷款≤200万"
    },
    other: "无犯罪/在逃/吸毒；无失信/被执行/限高/限出境；无在途案件；非黑名单",
    vehicle: {
      ownership: "限本人",
      fuel: "7座及以下燃油乘用车均可；7座以上准入特定高端品牌；林肯全部不准入",
      newEnergy: "7座及以下新能源（纯电/油电混动/插电混动/增程），评估值≥5万；准入品牌：奔驰/宝马/奥迪/保时捷/沃尔沃/大众/比亚迪/上汽通用/吉利/长安/奇瑞/本田/丰田/日产/红旗/特斯拉/问界/理想/零跑/埃安/小鹏/极氪/深蓝/小米/蔚来/领克/捷途/腾势/哈弗/极狐/岚图；混动车按车牌号位数区分（7位燃油/8位新能源）",
      banned: "商用车/公户车/营运车/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道",
      fuelAge: "车龄≤10年，里程≤20万公里",
      evAge: "非燃油车≤4年，里程≤8万公里",
      minAge: "里程差异1000公里内可接受",
      holdTime: "持有时长90天以上（以登记证日期为准），直系亲属过户不卡",
      inspection: "年检有效期内；违章一次性扣12分需放款前清分",
      insurance: "被保人本人或直系亲属；近12月有过户记录的，交强险无限制；险种：交强险+车损险与三者险二选一；交强险当前有效即可，商业险剩余＞30天（或当前有效+即将生效满足30天）",
      transferCount: "累计过户次数≤5次",
      releaseMortgage: "放款时无抵押"
    },
    income: "借款金额＞20万提供收入证明；月收入×20＞贷款金额；优先社保/公积金/银行流水，其次微信",
    materials: "身份证正反面原件（复印件直接拒）、行驶证、驾照、车险保单、车况影像、面谈记录表、面签视频(20万+)、面谈视频(全部)"
  },

  "国信华隆": {
    fullName: "国信华隆（金科事业部资金TD模式）产品大纲 2026.01.27",
    productType: "GX-XM",
    amount: "2万-20万",
    term: "24期、36期",
    rate: "未明确",
    ltv: "燃油车≤评估价90%；新能源≤评估价80%；沪牌(非沪C/R)燃油车≤评估价90%+10万",
    valuation: "车300「车况优秀车商收购价上限」（个人交易价最低值）；VIN码多车型默认中标配",
    age: "22-55周岁（证件有效期≥95天）",
    regions: "港澳台/青海/新疆/西藏暂不准入（新疆西藏身份证和车牌均不准入）；不接受三非客户；常住地为青海/北京/海南/黑龙江/吉林不准入",
    phone: "客户手机号须为本人实名且入网＞6个月（不认可提供证明）；不支持178/148/140/141/144/145/146/147/149/162/163/165/167/168/169/170/171/172/174/179/192等虚拟运营商号码",
    contact: "预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹",
    zhixi: "直系亲属只认可配偶、父母、子女（需提供关系证明）—— 持有时长、常住认定、驾照中均体现此范围",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "本人或直系亲属（含配偶、子女、父母）驾驶证并提供关系证明",
    industryBlacklist: "1.公检法司律/武警/部队在职；2.黄赌毒/博彩；3.贷款中介/地下钱庄/助贷同业/车商；4.高危职业；5.记者/新闻传媒；6.在校学生",
    residence: "不接受三非；常住认定（认可直系亲属材料）：本地户籍/半年以上房产(5选1)/本地公积金社保工资6月+/本地企业半年+/子女教育半年+/居住证满一年/近一年网购外卖订单",
    credit: {
      white: "不接受征信白户（公积金客户除外）",
      bad: "呆账/冻结/止付/核销/担保代偿/以资抵债拒绝（余额为0的忽略）；关注/次级/可疑/损失不准入；近1年无M2，近2年无M3；近24月总逾期≥6次；近12月总逾期≥3次",
      current: "贷款/贷记卡当前无逾期，账户状态正常",
      query: "近3个月贷款和信用卡审批查询≤25次（同一机构同一原因重复计算）",
      debt: "信用负债＞200万不准入"
    },
    other: "无小贷不良/失联；无犯罪/在逃/吸毒；无失信/限高/限出境/被执行；无在途案件；非黑名单；无终结案件；借贷纠纷：3年内被告不做，3年外被告需结合征信授信情况判断",
    vehicle: {
      ownership: "车辆必须在主借款人名下",
      fuel: "非营运燃油(蓝牌)乘用车9座及以下；7座以上仅受理高端品牌（林肯不准入）",
      newEnergy: "新能源(绿牌)乘用车：车龄≤5年(不含贷款年限)，里程≤10万公里，评估价≥8万，且为首任车主（或首任车主为直系亲属），小众品牌及租电车辆不准入",
      banned: "商用车/公户车/营运车/营转非/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道",
      fuelAge: "燃油车龄≤15年(不含贷款年限)，里程≤20万",
      evAge: "新能源车龄≤5年(不含贷款年限)，里程≤10万",
      minAge: "未明确",
      holdTime: "车辆持有3个月以上，直系亲属过户可准入（仅配偶/父母/子女）；企业公户转法人，公户+法人持有时长合计≥6个月；登记证丢失/补办需完整记录；客户名下1-3个月最高审批成数7成",
      inspection: "近12个月完成年检；违章扣11分以上需放款前完成清分",
      insurance: "险种：交强险、商业险；保单自放款日起有效期＞1个月（放款3日内生效即可）",
      transferCount: "未明确",
      releaseMortgage: "客户带押进件：本次贷款金额-上笔剩余本金≥5万 或 评估价≥上笔剩余本金2倍；放款前需完成解押；无抵押进件不校验上笔车贷余额（若上笔为无抵押需提供结清证明）"
    },
    income: "无财力证明要求（2026.05.27取消15万及以上需提供近半年银行流水规则）",
    materials: "身份证(有效期≥95天)、驾照(本人或直系亲属+关系证明)、结婚证明(已婚)、常住证明、车辆证明(登记证/行驶证/5张照片)、还款卡(指定银行一类卡)，GPS安装≥2台(有线无线各一)，先抵押后放款"
  },

  "蓝海": {
    fullName: "蓝海银行车抵贷产品大纲定稿【20251223】",
    productType: "个人乘用车辆抵押贷款（燃油车+新能源车分列）",
    amount: "燃油车≤50万；新能源≤30万",
    term: "燃油车≤48期；新能源≤36期（48期可申请以批复为准）",
    rate: "≤24%",
    ltv: "燃油车：京牌(不含京B)/沪牌(不含沪C)≤评估综合价值95%（京牌按车辆评估价50%计算，沪牌按9.3万计算）；其他城市≤80%。新能源：京/沪牌≤90%；其他城市≤70%",
    valuation: "未明确（参考行业标准车300）",
    age: "20-60周岁（对日）",
    regions: "香港、澳门、台湾暂不准入",
    phone: "本人实名制且入网＞6个月（不满足可补充使用证明）；第一联系人已婚必须为配偶，未婚/离异必须为直系亲属，未实名第一联系人框填实名朋友，配偶/直系亲属备注至第二联系人",
    contact: "第一联系人已婚必须为配偶，未婚/离异必须为直系亲属（预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹）",
    zhixi: "直系亲属认可：配偶、父母、子女、兄弟姐妹，包含姻亲（如婆媳关系等）",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】认可（身份证地址精确到门牌号一致）；【迁出地一致户口本】认可",
    driverLicense: "提供本人或直系亲属驾照",
    industryBlacklist: "1.不接受在校学生；2.经营贷借款人非公/检/法相关职业",
    residence: "不接受三非客户；常住认定（认可直系亲属材料）：本地户籍/半年以上房产(5选1)/本地公积金社保工资6月+/本地企业半年+/居住证满一年/近一年网购外卖订单/本地手机号半年+（只认可客户）",
    credit: {
      white: "不接受征信白户",
      bad: "呆账/冻结/止付/核销/担保代偿/以资抵债→拒绝；五级分类次级/可疑/损失→拒绝；近24/12/6个月依次无4/3/2及以上逾期",
      current: "未明确当前逾期",
      query: "未明确征信查询次数",
      debt: "未明确"
    },
    other: "无犯罪/失信/被执行记录，非黑名单客户（借贷纠纷不限制） | 征信板块不符合的内容，若资方预授信可通过，则可根据征信授信及客户整体资质选择性走《特殊客户申请》OA，OA通过后可进件",
    vehicle: {
      ownership: "车辆须在借款人本人名下",
      fuel: "未单独列出燃油准入车型（燃油车整体作为默认准入，见禁入清单反向排除）",
      newEnergy: "具体准入车型见附表（比亚迪/特斯拉/理想/赛力斯/吉利/长城/小米/小鹏/蔚来/奇瑞/长安/大众/宝马/零跑/奥迪/东风/上汽/奔驰/红旗/本田/丰田/沃尔沃等品牌指定车型）",
      banned: "商用车/公户车/营运车/营转非/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道；新能源另加：停产新能源厂商全部车型",
      fuelAge: "车龄≤10年(不含贷款年限)，里程≤15万公里",
      evAge: "车龄≤5年(不含贷款年限)，里程≤10万公里",
      minAge: "车辆评估价≥3万元",
      holdTime: "燃油车持有3个月以上，直系亲属过户不卡，公户转法人合计≥6个月；新能源纯电仅限首任车主，插电混合不限；登记证丢失/补办需完整记录",
      inspection: "车检有效期内",
      insurance: "险种：交强险、车损险、三者险(50万)、不计免赔；保单覆盖贷款前1个月；被保人本人或直系亲属",
      transferCount: "未明确",
      releaseMortgage: "未明确"
    },
    income: "有固定职业≤15万不用提供；＞15万提供收入证明；无固定职业全部提供。认定：房产证明/半年社保公积金/半年收入证明+工资流水/近半年体现还款能力的银行流水",
    materials: "三证一单（身份证、行驶证、车辆登记证、保险单）；电池租赁车型需买断证明；经营贷30万+需营业执照（法人或持股20%以上股东）"
  },

  "龙环盈峰": {
    fullName: "龙环-盈峰风控大纲 v3.0（2025.6.12 新增过户次数）",
    productType: "个人名下车抵贷（全款非营运车辆）",
    amount: "1.5-50万元",
    term: "12/24/36期",
    rate: "未明确",
    ltv: "燃油车：京牌/沪牌(沪C除外)12成放款，车300车商收购价最高值×90%(优秀车况)；新能源：按品牌区分，红旗/长安/极氪评估价＞10万限高6成，特斯拉/比亚迪/小鹏/蔚来/理想/奥迪/宝马/奔驰/埃安/问界/别克/大众/保时捷限高7成，小米评估价＞15万限高7成",
    valuation: "车300车商收购价最高值（车况优秀）",
    age: "20≤年龄≤65",
    regions: "建议黑龙江/辽宁/吉林/内蒙古/新疆/西藏等偏远地区暂不准入（业务发生地/居住地/工作地/车牌）；港澳台暂不准入",
    phone: "本人手机号须为实名制；非本人实名需补充直系亲属关系证明材料（不认可前妻/前夫，取消在网时长限制）；第一联系人已婚留配偶，不在婚留直系",
    contact: "第一联系人已婚留配偶，不在婚留直系（预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹）",
    zhixi: "直系亲属只包含配偶、父母、子女关系（购买时间条款明确），关系证明需能证明直接关系（如客户与父亲/爷爷同户口本，需录视频证明仅有一个儿子才可证明父子关系，或补充出生证明/公安局派出所盖章的关系证明）",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "本人名下或直系亲属名下（需提供关系证明）",
    industryBlacklist: "在校学生/私家侦探/地下钱庄/非法赌博/保镖/非法传销/涉黑涉毒；公检法律师记者从业人员、一线刑警/缉毒/防暴/消防/武警/保密单位/现役军人/杂技演员/船员（退役离职按新职业）；同行业（银行/保险正式员工除外）；曾虚假骗贷；曾因其他信息拒3月内；曾逾期严重；被执行未结案（金融借贷执行不准入/民间借贷无论原告被告均不准入）；失信人员/有案底；二手车经销商法人股东；吸毒/犯罪记录/不良社会背景",
    residence: "客户户籍/车牌/工作均不在本地必需提供（认可配偶材料）：本地半年+大房产+3月购物收货截图或水电费票/半年+营业执照/半年+社保/半年+公积金/本地满半年实名手机号（只认可本人）/申请地一年+消费快递记录",
    credit: {
      white: "不接受征信白户（没有账户开立记录）",
      bad: "所有币种账户状态呆账/冻结/止付/核销/担保代偿/以资抵债/强制执行→拒绝；五级分类次级/可疑/损失→拒绝；近24/12/6无4/3/2及以上，近12月无连5；D/G/Z/B拒绝；特殊交易含展期担保代偿以资抵债平仓追偿减免；账户状态呆账冻结止付追偿平仓担保物不足",
      current: "当前逾期＜2000可直接准入；≥2000拒绝（包括当月2000+当逾且有N的，需次月征信更新）",
      query: "近3个月查询≤30次（贷款审批+信用卡审批，同一机构同一原因视为同一次）；人行查询失败拒绝",
      debt: "总负债≤500万元（房屋按揭贷款除外）；相关还款责为次级/可疑/损失/呆账拒绝"
    },
    other: "百融近3月银+非银查询机构数≤60个；借贷纠纷：原告、被告均不做",
    vehicle: {
      ownership: "个人名下非营运车辆，车主本人申请",
      fuel: "7座及以下燃油均可；7座以上准入特定高端品牌（丰田酷路泽/雷克萨斯LX570/奔驰威霆/奔驰V级，不限座位数）；燃油向下兼容",
      newEnergy: "7座及以下新能源（插电混动/纯电/增程），租赁电池不准入，只做一手新车；新能源品牌车型见附表",
      banned: "以营利为目的车辆/公司车辆/房车/改装车/事故车/泡水车/火烧车/特种车辆/特殊牌照/冷门滞销车型(纳智捷/力帆/永源/青年莲花/四川野马/华泰/众泰/猎豹等)/查封/营转非/非正常渠道/无法抵押",
      fuelAge: "车龄≤12年(不含贷款年限)，里程≤25万（加贷款期限不超15年）",
      evAge: "车龄≤6年(不含贷款年限)，里程≤12万",
      minAge: "新能源车评估价见品牌附表",
      holdTime: "购买时间≥3个月；直系亲属间过户提供关系证明可正常申请（仅配偶/父母/子女）；公司车辆过户给法人，过户前后持有时长超3个月；补领/换领需满1个月",
      inspection: "行驶证显示年审有效期内免提供；否则提供年检证明",
      insurance: "请款时需补充交强险单（须为申请人本人交强险，非本人需合理说明）；车架号/发动机号与登记证一致",
      transferCount: "车辆登记办理过户次数超过6次限制进件",
      releaseMortgage: "前车贷银行/厂商金融/汽车金融（白名单）→直接准入；前车贷非白名单(征信可查)→近6期无逾期直接准入，近6期有逾期但≤7天可准入；前车贷未上征信→提供还款计划表及近6期流水，无逾期准入，逾期≤7天准入；其他情况解押1个月以上方可受理；新过户但上任车主解押时间不足仍受此限制"
    },
    income: "借款＞20万需提供财力证明，任选其一：房产证明(本人/配偶/担保人，只认房产证或产调)/近6月打卡工资流水/近6月社保公积金/个税app近6月收入明细/自雇人士营业执照+收入流水或水电费缴租单据/投保5年+保单",
    materials: "身份证(有效期内二代原件，消磁及临时身份证不可)/驾驶证(本人或直系亲属+关系证明)/行驶证/车辆登记证书/3张车辆照片(人车合影/铭牌/仪表盘)/签署合同/加押后绿本/交强险单"
  },

  "蒙商": {
    fullName: "蒙商消费车主贷产品大纲（2026.5.7 放款卡预留手机号必须与进件手机号一致）",
    productType: "车主消费贷款",
    amount: "≤20万",
    term: "≤48期",
    rate: "≤20%（IRR）",
    ltv: "车辆抵押成数≤9成；京牌/上海沪牌非沪C(燃油车)评估值+?万（原文缺失）",
    valuation: "三方数据评估「车况优秀的个人交易价下限」",
    age: "23-55周岁（对日）",
    regions: "港澳台/新疆/西藏暂不准入",
    phone: "本人手机号必须为实名制，入网时长＞6个月（不认可直系亲属号码）；第一联系人已婚必须为配偶，未婚/离异必须为直系亲属（对实名和入网无要求）",
    contact: "第一联系人已婚必须为配偶，未婚/离异必须为直系亲属（预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹）",
    zhixi: "不接受直系亲属驾照和手机号，不存在直系亲属认定问题",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "限借款人本人驾照（不接受直系亲属驾照）",
    industryBlacklist: "1.公检法司/武警/部队在职；2.黄赌毒/博彩；3.贷款中介/地下钱庄/助贷同业/车商；4.高危职业；5.记者/律师/新闻传媒；6.在校学生；7.其他龙环汇丰风控部认为高风险的行业",
    residence: "需提供本地常住认定：本地户籍/半年以上房产(5选1)/本地公积金社保工资6月+/本地企业半年+/居住证满半年/近半年网购外卖订单/本地手机号半年+(只认可客户实名)",
    credit: {
      white: "不接受征信白户",
      bad: "呆账/冻结/止付/核销/担保代偿/以资抵债（≥1元）→拒绝；五级分类关注/次级/可疑/损失（≥1元）→拒绝；近24/12/6无4/3/2及以上，单个账户近12月无连6",
      current: "当前逾期金额≥500元或当前最大逾期期数≥2→拒绝",
      query: "近1个月查询次数≤10次（贷后管理不计入查询次数），同一机构同一原因多次查询，按1次计入查询次数",
      debt: "信用类贷款总负债余额≤300万元（有抵押不算，如按揭/经营类房抵/车抵）"
    },
    other: "无犯罪/在逃/吸毒；无失信/被执行/限高/限出境；无在途案件；非黑名单；借贷纠纷：被告不做",
    vehicle: {
      ownership: "车辆在借款人本人名下",
      fuel: "非营运燃油乘用车7座及以下；7座以上准入特定高端品牌（丰田酷路泽/雷克萨斯LX570/奔驰威霆等）",
      newEnergy: "非纯电新能源7座以下（油电混动/插电混动/增程）；纯电仅新车落地价≥10万及以上，特定品牌不限落地价（特斯拉/蔚小理/比亚迪/吉利/埃安/长安/上汽通用/奇瑞/零跑/宝马/大众/长城/丰田/奔驰/日产/本田/奥迪/保时捷）",
      banned: "商用车/营运车/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道",
      fuelAge: "燃油车或新能源非纯电：车龄≤10年(不含贷款年限)",
      evAge: "新能源纯电：车龄≤5年(不含贷款年限)，里程≤10万公里",
      minAge: "未明确",
      holdTime: "＞1个月；京沪牌车辆不限",
      inspection: "近12个月完成年检；违章一次性扣12分需放款前完成清分",
      insurance: "交强险",
      transferCount: "累计过户次数不超过8次",
      releaseMortgage: "不限制"
    },
    income: "未明确（大纲中未列出财力证明要求）",
    materials: "三证一单（身份证、驾驶证、行驶证、交强险保单）+ 常住地认定"
  },

  "苏商": {
    fullName: "苏商银行（龙环汇丰）车抵贷产品大纲（2026.3.13）",
    productType: "个人乘用车辆抵押贷款",
    amount: "2-30万元（20万以上提供收入证明）",
    term: "≤48期（48期产品最高8成批复）",
    rate: "≤24%（IRR）",
    ltv: "抵押成数≤9成；48期≤8成；20万以上≤8成；上海沪牌非沪C/北京京牌(48期或20万以上最高8成)",
    valuation: "车300「车况优秀的个人交易价下限」",
    age: "22-60周岁（对日），年龄+期限(年)≤60",
    regions: "展业区域：苏/浙/沪/皖/湘/鄂/赣/云/贵/川/渝/晋/京/冀/辽/鲁/津/闽/粤/豫/陕/桂；不准入：新疆/西藏/黑龙江/吉林/青海/甘肃/内蒙/宁夏/海南（以身份证号及车牌限制）；港澳台暂不准入",
    phone: "本人手机号必须为实名制，入网时长＞6个月（认可直系亲属号码，需提供关系证明）；第一联系人已婚必须为配偶，未婚/离异必须为直系亲属（对实名和入网无要求）",
    contact: "第一联系人已婚必须为配偶，未婚/离异必须为直系亲属（预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹）",
    zhixi: "直系亲属认可：父母、子女、配偶（持有时长条款明确：直系亲属间过户提供关系证明即可进件；认可直系亲属手机号需关系证明；驾照限本人或直系亲属）",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "限借款人本人或其直系亲属驾照",
    industryBlacklist: "1.公检法司/武警/部队在职；2.黄赌毒/博彩；3.贷款中介/地下钱庄/助贷同业/车商；4.高危职业；5.记者/律师/新闻传媒；6.在校学生；7.其他龙环汇丰风控部认为高风险的行业",
    residence: "不接受三非客户；常住认定（认可直系亲属材料）：本地户籍/半年以上房产(5选1)/本地公积金社保工资6月+/本地企业半年+/居住证满一年/近一年网购外卖订单/本地手机号半年+(只认可客户实名)",
    credit: {
      white: "不接受征信白户",
      bad: "呆账/冻结/止付/核销/担保代偿/以资抵债（≥100元）→拒绝；五级分类关注/次级/可疑/损失（≥100元）→拒绝；近24/12/6无4/3/2及以上",
      current: "当前逾期金额＞1000元→拒绝",
      query: "近1个月查询机构数≤10个，近3个月查询次数≤30次（同一机构同一原因多次查询多次记录）",
      debt: "信用类贷款总负债余额≤500万元（有抵押不算，如按揭/经营类房抵/车抵）"
    },
    other: "无犯罪/在逃/吸毒；无失信/被执行/限高/限出境；无在途案件；非黑名单；借贷纠纷：3年内被告不做，3年外被告需结合征信授信情况判断；融资台数：同一客户最高1台，同一家庭最高2台",
    vehicle: {
      ownership: "车辆在借款人本人名下",
      fuel: "非营运燃油乘用车7座及以下；7座以上准入特定高端品牌（丰田酷路泽/雷克萨斯LX570/奔驰威霆等）",
      newEnergy: "非纯电新能源7座以下（油电混动/插电混动/增程）；纯电仅新车落地价≥10万以上，特定品牌（特斯拉/蔚小理/比亚迪）",
      banned: "商用车/公户车/营运车/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道",
      fuelAge: "燃油车或新能源非纯电：车龄≤10年(不含贷款年限)，里程≤20万公里",
      evAge: "新能源纯电：车龄≤3年(不含贷款年限)，里程≤20万公里",
      minAge: "未明确",
      holdTime: "对本任车主持有时长需＞3个月，直系亲属（父母、子女、配偶）间过户、公司-法人间过户，提供相关证明，可以进件",
      inspection: "近12个月完成年检；违章一次性扣12分需放款前完成清分",
      insurance: "交强险被保人不做要求；商业险被保人本人或直系亲属（投保人不做要求）；险种：交强险+车损险+三者险(50万)+不计免赔；保单覆盖贷款前1个月",
      transferCount: "累计过户次数不超过8次（含车商过户次数）",
      releaseMortgage: "1.上笔抵押权人为银行/厂商金融/汽车金融/限牌城市(北上)及渠道自身存量→直接申请放款前解抵；2.其他抵押权人还款12期+→直接申请放款前解抵；3.其他抵押权人还款不足12期→解押满7天以上可正常受理"
    },
    income: "贷款金额＞20万需提供收入证明",
    materials: "三证一单（身份证、驾驶证、行驶证及保险单）+ 常住地认定 + 直系认定材料证明"
  },

  "长银": {
    fullName: "长银消金产品大纲",
    productType: "个人乘用车辆抵押贷款",
    amount: "1-20万元",
    term: "36期",
    rate: "≤IRR 23.95%",
    ltv: "京牌(燃油车)≤150%（京B不准入）；沪牌非沪C(燃油车)≤评估价+10万元；其他城市(燃油车、新能源)≤评估价90%",
    valuation: "车300「车况优秀的个人交易价下限」",
    age: "20-55周岁（对日）；小于26周岁需提供近半年连续社保，无社保无法授信",
    regions: "港澳台、新疆、西藏、青海暂不准入",
    phone: "本人手机号须为实名且入网＞6个月；第一联系人须为直系亲属（实名及入网无要求）",
    contact: "第一联系人须为直系亲属（预留联系人直系亲属范围为配偶、父母、子女、兄弟姐妹）",
    zhixi: "直系亲属认可：配偶、父母、子女（驾照条款明确）；预留联系人直系亲属范围：配偶、父母、子女、兄弟姐妹",
    relationProof: "【通用】结婚证、户口本；【出生证明】认可，但仅证明父母与子女关系，不可作为夫妻关系证明；【派出所证明】不认可；【地址一致身份证】不认可；【迁出地一致户口本】不认可",
    driverLicense: "限借款人本人或其直系亲属驾照（配偶、父母、子女）",
    industryBlacklist: "1.公检法司/武警/部队在职；2.黄赌毒/博彩；3.贷款中介/地下钱庄/助贷同业/车商；4.高危职业（潜水/跳伞/蹦极/杂技/海员/下井矿工/私家侦探/保镖）；5.记者/新闻传媒；6.在校学生",
    residence: "不接受三非客户；本地常住认定（认可直系亲属材料）：本地户籍/半年以上房产(5选1)/本地公积金社保打卡工资6月+/自雇人士本地企业半年+/居住证满一年/近一年网购外卖订单/本地手机号半年+(只认可客户)",
    credit: {
      white: "不接受征信白户",
      bad: "呆账/冻结/止付/核销/担保代偿/以资抵债/展期→拒绝；五级分类次级/可疑/损失→拒绝；近24月无4、近12月无3、近6月无2、近12月无连6",
      current: "贷款当前无逾期；信用卡当前逾期≤500元",
      query: "1个月＜15次，3个月＜25次，6个月≤35次（仅贷款审批+信用卡审批）",
      debt: "未明确"
    },
    other: "无犯罪/在逃/吸毒；无失信/被执行/限高/限出境；无在途案件；非网贷/反欺诈/反洗钱黑名单；借贷纠纷：被告不做；融资台数：同一客户仅允许1台",
    vehicle: {
      ownership: "车辆在借款人本人名下",
      fuel: "非营运燃油乘用车7座及以下；7座以上准入特定高端品牌（林肯不准入）",
      newEnergy: "非纯电新能源7座以下（油电混动/插电混动/增程）；纯电仅新车落地价≥10万，市场主流品牌（电池租赁需买断）",
      banned: "商用车/公户车/营运车/查封车/黑牌车/大事故车/特种车/特殊牌照/改装车/房车/LCV/网约车/非常见跑车/非正常渠道",
      fuelAge: "车龄≤10年(不含贷款年限)，里程≤20万公里",
      evAge: "车龄≤6年(不含贷款年限)，里程≤10万公里",
      minAge: "未明确",
      holdTime: "持有1个月以上，直系亲属过户不卡；企业公户转法人，公户+法人合计≥6个月；京沪牌不限（沪C除外）",
      inspection: "有效交强险保单",
      insurance: "交强险",
      transferCount: "未明确",
      releaseMortgage: "未明确"
    },
    income: "小于26周岁需提供近半年连续社保",
    materials: "三证（身份证、驾驶证、行驶证）+ 常住地认定 + 直系认定材料 + 有效交强险保单"
  }
};

// ============ 应用逻辑 ============
let currentProduct = 'all';

function selectProduct(product) {
  currentProduct = product;
  document.querySelectorAll('.product-item').forEach(i => i.classList.remove('active'));
  const el = document.querySelector(`[data-product="${product}"]`);
  if (el) el.classList.add('active');
  renderProduct(product);
  document.getElementById('searchInput').value = '';
}

function renderProduct(product) {
  const area = document.getElementById('contentArea');
  if (product === 'all') {
    area.innerHTML = `<div class="welcome">
      <h2>📋 全部产品概览</h2>
      <div style="max-width:900px;margin:20px auto;text-align:left">${renderAllProductsSummary()}</div>
    </div>`;
    return;
  }
  const data = knowledgeBase[product];
  if (!data) { area.innerHTML = '<div class="welcome"><h2>未找到该产品</h2></div>'; return; }
  area.innerHTML = renderProductDetail(product, data);
}

function renderAllProductsSummary() {
  let html = '';
  for (const [name, d] of Object.entries(knowledgeBase)) {
    html += `<div class="card" style="cursor:pointer" data-action="selectProductLink" data-product="${name}">
      <h3><span class="icon"></span>${name} <span class="product-badge">${d.amount}</span> <span class="tag-green">${d.productType}</span></h3>
      <table class="rule-table">
        <tr><td>年龄</td><td>${d.age}</td></tr>
        <tr><td>直系亲属定义</td><td>${d.zhixi.substring(0,100)}${d.zhixi.length>100?'...':''}</td></tr>
        <tr><td>驾照要求</td><td>${d.driverLicense}</td></tr>
        <tr><td>车龄(燃油/新能源)</td><td>${d.vehicle.fuelAge} / ${d.vehicle.evAge}</td></tr>
        <tr><td>持有时长</td><td>${d.vehicle.holdTime||'未明确'}</td></tr>
        <tr><td>过户次数</td><td>${d.vehicle.transferCount||'未明确'}</td></tr>
      </table>
    </div>`;
  }
  return html;
}

function renderProductDetail(product, d) {
  return `
    <div class="card">
      <h3><span class="icon"></span>${product} - 产品要素</h3>
      <table class="rule-table">
        <tr><td>产品全称</td><td>${d.fullName}</td></tr>
        <tr><td>产品类型</td><td>${d.productType}</td></tr>
        <tr><td>贷款金额</td><td><span class="highlight">${d.amount}</span></td></tr>
        <tr><td>贷款期限</td><td>${d.term}</td></tr>
        <tr><td>利率</td><td>${d.rate}</td></tr>
        <tr><td>贷款成数(LTV)</td><td>${d.ltv}</td></tr>
        <tr><td>评估价来源</td><td>${d.valuation}</td></tr>
      </table>
    </div>

    <div class="card">
      <h3><span class="icon"></span>客户准入</h3>
      <table class="rule-table">
        <tr><td>年龄</td><td><span class="highlight">${d.age}</span></td></tr>
        <tr><td>户籍/区域限制</td><td>${d.regions}</td></tr>
        <tr><td>手机号要求</td><td>${d.phone}</td></tr>
        <tr><td>第一联系人要求</td><td>${d.contact||'未明确'}</td></tr>
        <tr><td>驾照要求</td><td>${d.driverLicense}</td></tr>
        <tr><td>禁入行业</td><td>${d.industryBlacklist}</td></tr>
        <tr><td>常住认定</td><td>${d.residence}</td></tr>
      </table>
    </div>

    <div class="card" style="border-left:3px solid #fa8c16">
      <h3><span class="icon" style="background:#fa8c16"></span>⭐ 直系亲属认定</h3>
      <div style="padding:12px;background:#fffbe6;border-radius:4px;font-size:13px;line-height:1.8">
        ${d.zhixi}
      </div>
      ${d.relationProof ? `<div style="padding:12px;background:#f0f5ff;border-radius:4px;margin-top:8px;font-size:13px;line-height:1.8"><strong>📋 关系证明要求：</strong><br>${d.relationProof}</div>` : ''}
    </div>

    <div class="card">
      <h3><span class="icon"></span>征信要求</h3>
      <table class="rule-table">
        <tr><td>白户</td><td>${d.credit.white}</td></tr>
        <tr><td>不良记录</td><td>${d.credit.bad}</td></tr>
        <tr><td>当前逾期</td><td>${d.credit.current}</td></tr>
        <tr><td>查询次数</td><td>${d.credit.query}</td></tr>
        <tr><td>负债限制</td><td>${d.credit.debt}</td></tr>
        ${d.other ? `<tr><td>其他要求</td><td>${d.other}</td></tr>` : ''}
      </table>
    </div>

    <div class="card">
      <h3><span class="icon"></span>车辆准入</h3>
      <table class="rule-table">
        <tr><td>车辆权属</td><td>${d.vehicle.ownership}</td></tr>
        <tr><td>燃油车</td><td>${d.vehicle.fuel}</td></tr>
        <tr><td>新能源车</td><td>${d.vehicle.newEnergy}</td></tr>
        <tr><td>禁入车型</td><td>${d.vehicle.banned}</td></tr>
        <tr><td>燃油车龄/里程</td><td><span class="highlight">${d.vehicle.fuelAge}</span></td></tr>
        <tr><td>新能源车龄/里程</td><td><span class="highlight">${d.vehicle.evAge}</span></td></tr>
        <tr><td>最低评估价</td><td>${d.vehicle.minAge||'未明确'}</td></tr>
        <tr><td>持有时长</td><td>${d.vehicle.holdTime||'未明确'}</td></tr>
        <tr><td>年检及违章</td><td>${d.vehicle.inspection||'未明确'}</td></tr>
        <tr><td>保险要求</td><td>${d.vehicle.insurance||'未明确'}</td></tr>
        <tr><td>过户次数</td><td>${d.vehicle.transferCount||'未明确'}</td></tr>
        <tr><td>解押要求</td><td>${d.vehicle.releaseMortgage||'未明确'}</td></tr>
      </table>
    </div>

    <div class="card">
      <h3><span class="icon"></span>进件材料与财力证明</h3>
      <table class="rule-table">
        <tr><td>财力证明门槛</td><td><span class="highlight">${d.income}</span></td></tr>
        <tr><td>进件材料</td><td>${d.materials}</td></tr>
      </table>
    </div>
  `;
}

// ============ 搜索与问答 ============
function handleSearch(e) {
  if (e.key === 'Enter') doSearch(e.target.value);
}

function doSearch(query) {
  document.getElementById('searchInput').value = query;
  const area = document.getElementById('contentArea');
  if (!query.trim()) { renderProduct(currentProduct); return; }

  const q = query.toLowerCase();
  
  // 产品识别
  const productMap = {
    '易生': '易生小贷', '中关村': '中关村', '国信': '国信华隆', '华隆': '国信华隆',
    '蓝海': '蓝海', '龙环': '龙环盈峰', '盈峰': '龙环盈峰',
    '蒙商': '蒙商', '苏商': '苏商', '长银': '长银', '消金': '长银'
  };
  
  let targetProduct = null;
  for (const [kw, prod] of Object.entries(productMap)) {
    if (query.includes(kw)) { targetProduct = prod; break; }
  }

  // 主题识别
  const topics = {
    '直系亲属': 'zhixi', '驾照': 'driverLicense', '手机号': 'phone',
    '年龄': 'age', '征信': 'credit', '查询次数': 'query', '查询': 'query',
    '车辆准入': 'vehicle', '车龄': 'vehicle_age', '里程': 'vehicle_age',
    '持有时长': 'holdTime', '过户': 'transferCount', '解押': 'releaseMortgage',
    '保险': 'insurance', '财力': 'income', '收入': 'income',
    '禁入': 'industry', '行业': 'industry', '常住': 'residence',
    '贷款成数': 'ltv', '成数': 'ltv', '利率': 'rate', '金额': 'amount',
    '期限': 'term', '材料': 'materials', '联系人': 'contact',
    '区域': 'regions', '户籍': 'regions', '权属': 'ownership',
    '新能源': 'newEnergy', '燃油': 'fuel', '车型': 'vehicle_type',
    '借贷纠纷': 'dispute', '纠纷': 'dispute', '被告': 'dispute',
    '逾期': 'credit_bad', '不良': 'credit_bad', '黑户': 'credit_white',
    '负债': 'credit_debt', '征信要求': 'credit',
    '当前逾期': 'credit_current', '白户': 'credit_white',
    '估值': 'valuation', '车300': 'valuation',
    '关系证明': 'relationProof',
    '户口本': 'relationProof', '结婚证': 'relationProof',
    '出生证明': 'relationProof', '身份证': 'relationProof',
    '派出所证明': 'relationProof'
  };

  let topic = null;
  for (const [kw, t] of Object.entries(topics)) {
    if (q.includes(kw)) { topic = t; break; }
  }

  // 构建结果
  let html = `<div class="card"><h3>🔍 搜索: "${query}"</h3>`;

  if (targetProduct) {
    const d = knowledgeBase[targetProduct];
    html += `<p style="margin-bottom:12px">定位产品：<span class="product-badge">${targetProduct}</span></p>`;
    const answerHtml = buildAnswer(targetProduct, d, topic, query);
    html += answerHtml;
    
    // ---- 自动检测不确定性并标记 ----
    autoFlagFromAnswer(targetProduct, query, topic, answerHtml, d);
  } else {
    // 先尝试反向条件筛选
    const filterResult = tryReverseFilter(query, topic);
    if (filterResult) {
      html += filterResult;
      autoFlagFromAnswer(null, query, topic, filterResult, null);
    } else {
      // 跨产品搜索
      html += `<p style="margin-bottom:12px">跨产品搜索</p>`;
      const answerHtml = buildCrossProductAnswer(topic, query);
      html += answerHtml;
      
      // 跨产品搜索也检查
      autoFlagFromAnswer(null, query, topic, answerHtml, null);
    }
  }

  html += `</div>`;
  area.innerHTML = html;
}

function buildAnswer(product, d, topic, query) {
  let html = '';
  
  if (fuzzyIncludes(query, '直系亲属') || topic === 'zhixi' || topic === 'relationProof' || fuzzyIncludes(query, '关系证明')) {
    html += `<div class="card" style="border-left:3px solid #fa8c16">
      <h3>⭐ ${product} - 直系亲属认定</h3>
      <div style="padding:12px;background:#fffbe6;border-radius:4px;font-size:14px;line-height:1.8">${d.zhixi}</div>
      ${d.relationProof ? `<div style="padding:12px;background:#f0f5ff;border-radius:4px;margin-top:8px;font-size:14px;line-height:1.8"><strong>📋 关系证明要求：</strong><br>${d.relationProof}</div>` : ''}
    </div>`;
  }
  if (fuzzyIncludes(query, '驾照') || topic === 'driverLicense') {
    html += `<div class="search-result"><strong>${product} 驾照要求：</strong>${d.driverLicense}</div>`;
  }
  if (fuzzyIncludes(query, '年龄') || topic === 'age') {
    html += `<div class="search-result"><strong>${product} 年龄要求：</strong><span class="highlight">${d.age}</span></div>`;
  }
  if (fuzzyIncludes(query, '手机') || topic === 'phone') {
    html += `<div class="search-result"><strong>${product} 手机号要求：</strong>${d.phone}</div>`;
  }
  if (fuzzyIncludes(query, '联系人') || topic === 'contact') {
    html += `<div class="search-result"><strong>${product} 第一联系人要求：</strong>${d.contact||'未明确'}</div>`;
  }
  if (topic === 'credit' || topic === 'query') {
    html += `<div class="search-result"><strong>${product} 征信查询次数：</strong>${d.credit.query}</div>`;
    html += `<div class="search-result"><strong>${product} 征信不良记录：</strong>${d.credit.bad}</div>`;
    html += `<div class="search-result"><strong>${product} 当前逾期：</strong>${d.credit.current}</div>`;
  }
  if (topic === 'ltv' || fuzzyIncludes(query, '成数')) {
    html += `<div class="search-result"><strong>${product} 贷款成数：</strong>${d.ltv}</div>`;
  }
  if (topic === 'rate') {
    html += `<div class="search-result"><strong>${product} 利率：</strong>${d.rate}</div>`;
  }
  if (topic === 'amount') {
    html += `<div class="search-result"><strong>${product} 贷款金额：</strong><span class="highlight">${d.amount}</span></div>`;
  }
  if (topic === 'term') {
    html += `<div class="search-result"><strong>${product} 贷款期限：</strong>${d.term}</div>`;
  }
  if (topic === 'vehicle_age') {
    html += `<div class="search-result"><strong>${product} 燃油车龄/里程：</strong>${d.vehicle.fuelAge}</div>`;
    html += `<div class="search-result"><strong>${product} 新能源车龄/里程：</strong>${d.vehicle.evAge}</div>`;
  }
  if (fuzzyIncludes(query, '持有时长') || topic === 'holdTime') {
    html += `<div class="search-result"><strong>${product} 车辆持有时长：</strong>${d.vehicle.holdTime||'未明确'}</div>`;
  }
  if (fuzzyIncludes(query, '过户') || topic === 'transferCount') {
    html += `<div class="search-result"><strong>${product} 过户次数限制：</strong>${d.vehicle.transferCount||'未明确'}</div>`;
  }
  if (fuzzyIncludes(query, '解押') || topic === 'releaseMortgage') {
    html += `<div class="search-result"><strong>${product} 解押要求：</strong>${d.vehicle.releaseMortgage||'未明确'}</div>`;
  }
  if (topic === 'insurance') {
    html += `<div class="search-result"><strong>${product} 保险要求：</strong>${d.vehicle.insurance||'未明确'}</div>`;
  }
  if (topic === 'income') {
    html += `<div class="search-result"><strong>${product} 财力证明门槛：</strong><span class="highlight">${d.income}</span></div>`;
  }
  if (topic === 'industry') {
    html += `<div class="search-result"><strong>${product} 禁入行业：</strong>${d.industryBlacklist}</div>`;
  }
  if (topic === 'residence') {
    html += `<div class="search-result"><strong>${product} 常住认定：</strong>${d.residence}</div>`;
  }
  if (topic === 'regions') {
    html += `<div class="search-result"><strong>${product} 区域限制：</strong>${d.regions}</div>`;
  }
  if (topic === 'vehicle_type') {
    html += `<div class="search-result"><strong>${product} 燃油车准入：</strong>${d.vehicle.fuel}</div>`;
    html += `<div class="search-result"><strong>${product} 新能源车准入：</strong>${d.vehicle.newEnergy}</div>`;
  }
  if (topic === 'materials') {
    html += `<div class="search-result"><strong>${product} 进件材料：</strong>${d.materials}</div>`;
  }
  if (topic === 'dispute') {
    html += `<div class="search-result"><strong>${product} 借贷纠纷规则：</strong>${d.other}</div>`;
  }
  if (topic === 'credit_bad') {
    html += `<div class="search-result"><strong>${product} 征信不良记录：</strong>${d.credit.bad}</div>`;
  }
  if (topic === 'credit_current') {
    html += `<div class="search-result"><strong>${product} 当前逾期要求：</strong>${d.credit.current}</div>`;
  }
  if (topic === 'credit_debt') {
    html += `<div class="search-result"><strong>${product} 征信负债限制：</strong>${d.credit.debt}</div>`;
  }
  if (topic === 'credit_white') {
    html += `<div class="search-result"><strong>${product} 征信白户要求：</strong>${d.credit.white}</div>`;
  }
  if (topic === 'valuation') {
    html += `<div class="search-result"><strong>${product} 估值方式：</strong>${d.valuation}</div>`;
  }
  if (topic === 'fuel') {
    html += `<div class="search-result"><strong>${product} 燃油车准入：</strong>${d.vehicle.fuel}</div>`;
  }
  if (topic === 'newEnergy') {
    html += `<div class="search-result"><strong>${product} 新能源车准入：</strong>${d.vehicle.newEnergy}</div>`;
  }
  if (topic === 'ownership') {
    html += `<div class="search-result"><strong>${product} 车辆权属：</strong>${d.vehicle.ownership}</div>`;
  }

  if (!html) {
    html += `<div class="search-result"><strong>${product} 完整规则：</strong>请查看下方产品详情</div>`;
    html += renderProductDetail(product, d);
  } else {
    html += `<div style="margin-top:12px"><a href="#" data-action="selectProductLink" data-product="${product}" style="color:#1890ff;font-size:13px">→ 查看 ${product} 完整大纲</a></div>`;
  }

  return html;
}

// ============ 反向条件筛选 ============

// 文本归一化：去标点、合并空白、小写，用于模糊匹配
function normalizeText(text) {
  if (!text) return '';
  return text.replace(/[，。！？、；：""''（）【】《》\s,.!?;:'"()\[\]{}]/g, '').toLowerCase();
}

// 模糊包含：归一化后检查是否包含关键词
function fuzzyIncludes(text, keyword) {
  return normalizeText(text).includes(normalizeText(keyword));
}

function tryReverseFilter(query, topic) {
  const q = query.toLowerCase();
  const allProducts = Object.keys(knowledgeBase);
  
  // 检测筛选型问句：哪个/哪些/什么 + 产品/资方 + 能/可以/支持
  const isReverse = /(哪个|哪些|什么|有没有|有没有哪个).*(产品|资方|银行|消金|小贷).*(能|可以|支持|做到|达到|到|受理|准入)/.test(query) ||
                    /(哪个|哪些).*(能|可以|支持|做到|达到)/.test(query) ||
                    /(产品|资方|银行).*(能|可以|做到|达到).*(周岁|万|期|成|岁)/.test(query) ||
                    /(筛选|过滤|找出|列出).*(满足|符合|支持|能).*(条件|要求|的)/.test(query) ||
                    /(哪个|哪些).*(提供|支持|认可|接受|能)/.test(query);
  if (!isReverse) return null;

  // 提取数值条件
  let numMatch, condType;
  
  // 年龄: "60周岁""60岁"
  numMatch = query.match(/(\d+)\s*(周?岁)/);
  if (numMatch) condType = 'age';
  
  // 金额: "30万""20万元"
  if (!condType) {
    numMatch = query.match(/(\d+)\s*万/);
    if (numMatch) condType = 'amount';
  }
  
  // 期限: "48期""36期"
  if (!condType) {
    numMatch = query.match(/(\d+)\s*期/);
    if (numMatch) condType = 'term';
  }
  
  // 成数: "9成""8成"
  if (!condType) {
    numMatch = query.match(/(\d+)\s*成/);
    if (numMatch) condType = 'ltv';
  }

  if (!condType || !numMatch) {
    // 数值条件不匹配，尝试文字条件反向筛选
    return tryTextReverseFilter(query, topic, allProducts);
  }

  const targetNum = parseInt(numMatch[1]);
  const operator = (q.includes('以下') || q.includes('不超过') || q.includes('小于')) ? '<=' : '>=';
  
  // 按条件扫描全部产品
  const results = [];
  for (const p of allProducts) {
    const d = knowledgeBase[p];
    let match = false;
    let displayValue = '';
    
    if (condType === 'age') {
      const info = extractAgeInfo(d.age, targetNum, operator);
      if (info.match) { match = true; displayValue = info.display; }
    } else if (condType === 'amount') {
      const info = extractAmountInfo(d.amount, targetNum, operator);
      if (info.match) { match = true; displayValue = info.display; }
    } else if (condType === 'term') {
      const info = extractTermInfo(d.term, targetNum, operator);
      if (info.match) { match = true; displayValue = info.display; }
    } else if (condType === 'ltv') {
      const info = extractLtvInfo(d.ltv, targetNum, operator);
      if (info.match) { match = true; displayValue = info.display; }
    }
    
    if (match) {
      results.push({ product: p, value: displayValue, data: d });
    }
  }

  if (results.length === 0) {
    return `<p style="margin-bottom:12px">🔍 反向筛选: "${query}"</p>
      <div class="no-result">没有产品满足此条件</div>`;
  }

  let html = `<p style="margin-bottom:12px">🔍 反向筛选: "${query}"</p>`;
  html += `<h3 style="margin-top:16px">✅ 满足条件的产品（${results.length}个）</h3>`;
  html += `<table class="rule-table" style="margin-top:8px">`;
  
  const condLabels = { age: '年龄上限', amount: '贷款金额', term: '贷款期限', ltv: '贷款成数' };
  html += `<tr><th style="width:120px">产品</th><th>${condLabels[condType]}</th></tr>`;
  
  for (const r of results) {
    html += `<tr><td style="font-weight:700"><a href="#" data-action="selectProductLink" data-product="${r.product}" style="color:#1890ff">${r.product}</a></td><td>${r.value}</td></tr>`;
  }
  html += `</table>`;

  // 也列出不满足的产品
  const notMatched = allProducts.filter(p => !results.find(r => r.product === p));
  if (notMatched.length > 0) {
    html += `<details style="margin-top:12px"><summary style="cursor:pointer;color:#999;font-size:13px">❌ 不满足条件的产品（${notMatched.length}个）</summary>`;
    html += `<table class="rule-table" style="margin-top:8px">`;
    for (const p of notMatched) {
      const d = knowledgeBase[p];
      let dv = '';
      if (condType === 'age') dv = d.age;
      else if (condType === 'amount') dv = d.amount;
      else if (condType === 'term') dv = d.term;
      else if (condType === 'ltv') dv = d.ltv;
      html += `<tr><td style="font-weight:700">${p}</td><td style="color:#999">${dv}</td></tr>`;
    }
    html += `</table></details>`;
  }

  return html;
}

// ============ 文字条件反向筛选 ============
// 处理"哪个产品能提供XX""哪些产品支持YY"这类非数值型筛选
function tryTextReverseFilter(query, topic, allProducts) {
  // 字段 → 产品数据路径 映射表（与 buildCrossProductAnswer 的 fieldMap 同构）
  const textFieldMap = {
    'relationProof': { field: 'relationProof', label: '关系证明要求' },
    'zhixi':          { field: 'zhixi', label: '直系亲属认定' },
    'driverLicense':  { field: 'driverLicense', label: '驾照要求' },
    'phone':          { field: 'phone', label: '手机号要求' },
    'materials':      { field: 'materials', label: '进件材料' },
    'contact':        { field: 'contact', label: '联系人要求' },
    'residence':      { field: 'residence', label: '常住认定' },
    'regions':        { field: 'regions', label: '展业/禁入区域' },
    'valuation':      { field: 'valuation', label: '估值方式' },
    'insurance':      { field: 'vehicle.insurance', label: '保险要求' },
    'releaseMortgage':{ field: 'vehicle.releaseMortgage', label: '解押要求' },
    'fuel':           { field: 'vehicle.fuel', label: '燃油车准入' },
    'newEnergy':      { field: 'vehicle.newEnergy', label: '新能源车准入' },
    'ownership':      { field: 'vehicle.ownership', label: '车辆权属要求' },
    'industry':       { field: 'industryBlacklist', label: '禁入行业' },
  };

  // 文档名/具体关键词 → 字段 映射（覆盖用户未提主题词只说了具体文档名的情况）
  const keywordToField = {
    '户口本':       'relationProof',
    '结婚证':       'relationProof',
    '出生证明':     'relationProof',
    '身份证':       'relationProof',
    '派出所证明':   'relationProof',
    '驾照':         'driverLicense',
    '驾驶证':       'driverLicense',
    '手机号':       'phone',
    '手机':         'phone',
  };

  // 确定要查哪个字段：优先用传入的 topic，其次字段标签，最后用文档名关键词映射
  let targetField = null, targetLabel = '';
  if (topic && textFieldMap[topic]) {
    targetField = textFieldMap[topic].field;
    targetLabel = textFieldMap[topic].label;
  } else {
    for (const [t, cfg] of Object.entries(textFieldMap)) {
      if (fuzzyIncludes(query, cfg.label)) {
        targetField = cfg.field;
        targetLabel = cfg.label;
        topic = t;
        break;
      }
    }
  }
  // 兜底：用文档名关键词映射
  if (!targetField) {
    for (const [kw, t] of Object.entries(keywordToField)) {
      if (fuzzyIncludes(query, kw) && textFieldMap[t]) {
        targetField = textFieldMap[t].field;
        targetLabel = textFieldMap[t].label;
        topic = t;
        break;
      }
    }
  }

  // 辅助函数：取嵌套字段
  function getByPath(obj, path) {
    const parts = path.split('.');
    let v = obj;
    for (const p of parts) { if (v == null) return null; v = v[p]; }
    return v;
  }

  // 提取搜索关键词：去掉问句结构和主题词
  let keywords = query
    .replace(/(哪个|哪些|什么|有没有|产品|资方|银行|消金|小贷|能|可以|支持|做到|达到|受理|准入|提供|认可|接受|不认可|作为|当|的|了|吗|帮我|帮忙|查|找|搜|一下|看看|问)/g, ' ')
    .replace(/\s+/g, ' ').trim();

  // 也去掉已识别到的主题词/字段标签
  if (targetLabel) keywords = keywords.replace(new RegExp(targetLabel, 'g'), '').replace(/\s+/g, ' ').trim();

  // ---- 单字段模式（已知目标字段） ----
  if (targetField && keywords && keywords.length >= 2) {
    const matched = [];
    for (const p of allProducts) {
      const d = knowledgeBase[p];
      const val = getByPath(d, targetField);
      if (val && fuzzyIncludes(val, keywords)) {
        matched.push({ product: p, value: val });
      }
    }
    return buildTextFilterResult(query, keywords, targetLabel, matched, allProducts, getByPath, targetField);
  }

  // ---- 全字段扫描模式（未知目标字段，扫所有文本字段） ----
  if (!targetField && keywords && keywords.length >= 2) {
    // 对每个产品 × 每个字段，找出包含 keywords 的字段
    const fieldMatches = {}; // { product: [{ field, label, value }] }
    for (const p of allProducts) {
      const d = knowledgeBase[p];
      const hits = [];
      for (const [t, cfg] of Object.entries(textFieldMap)) {
        const val = getByPath(d, cfg.field);
        if (val && fuzzyIncludes(val, keywords)) {
          hits.push({ field: cfg.field, label: cfg.label, value: val });
        }
      }
      if (hits.length > 0) {
        fieldMatches[p] = hits;
      }
    }

    const matchedProducts = Object.keys(fieldMatches);
    if (matchedProducts.length === 0) {
      // 完全没匹配，返回提示
      let html = `<p style="margin-bottom:12px">🔍 反向筛选: "${query}"</p>`;
      html += `<div class="no-result">未在任何产品的任何字段中找到"${keywords}"相关内容</div>`;
      return html;
    }

    // 生成结果：先给直接答案，再按产品展示匹配的字段
    let html = `<p style="margin-bottom:12px">🔍 反向筛选: "${query}"</p>`;

    if (matchedProducts.length === 1) {
      const product = matchedProducts[0];
      const labels = fieldMatches[product].map(h => h.label).join('、');
      html += `<div style="padding:16px;background:#f6ffed;border:1px solid #b7eb8f;border-radius:6px;margin-bottom:12px">
        <strong style="font-size:16px;color:#52c41a">✅ ${product}</strong>（匹配字段：${labels}）
      </div>`;
    } else {
      html += `<div style="padding:16px;background:#f6ffed;border:1px solid #b7eb8f;border-radius:6px;margin-bottom:12px">
        <strong style="font-size:16px;color:#52c41a">✅ ${matchedProducts.length}个产品</strong>匹配到"${keywords}"：${matchedProducts.join('、')}
      </div>`;
    }

    // 详情：每个产品展示匹配的字段
    for (const p of matchedProducts) {
      html += `<h3 style="margin-top:12px">📋 ${p}</h3>`;
      html += `<table class="rule-table" style="margin-top:8px">`;
      for (const h of fieldMatches[p]) {
        const highlightedVal = h.value.replace(
          new RegExp(keywords.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
          '<span class="highlight">$&</span>'
        );
        html += `<tr><td style="font-weight:700;width:120px">${h.label}</td><td>${highlightedVal}</td></tr>`;
      }
      html += `</table>`;
    }

    // 不匹配的产品
    const unmatched = allProducts.filter(p => !fieldMatches[p]);
    if (unmatched.length > 0) {
      html += `<details style="margin-top:12px"><summary style="cursor:pointer;color:#999;font-size:13px">❌ 未匹配到"${keywords}"的产品（${unmatched.length}个）</summary>`;
      html += `<p style="color:#999;font-size:13px;padding:8px">${unmatched.join('、')}</p></details>`;
    }

    return html;
  }

  // 关键词太短或提取失败，回退到跨产品对比
  return null;

  // 内嵌：单字段模式的结果生成（复用逻辑）
  function buildTextFilterResult(query, keywords, label, matched, allProducts, getByPath, targetField) {
    let html = `<p style="margin-bottom:12px">🔍 反向筛选: "${query}"</p>`;
    if (matched.length === 0) {
      html += `<div class="no-result">没有产品在"${label}"中包含"${keywords}"相关内容</div>`;
      return html;
    }
    if (matched.length === 1) {
      html += `<div style="padding:16px;background:#f6ffed;border:1px solid #b7eb8f;border-radius:6px;margin-bottom:12px">
        <strong style="font-size:16px;color:#52c41a">✅ ${matched[0].product}</strong> 可以提供
      </div>`;
    } else {
      html += `<div style="padding:16px;background:#f6ffed;border:1px solid #b7eb8f;border-radius:6px;margin-bottom:12px">
        <strong style="font-size:16px;color:#52c41a">✅ ${matched.length}个产品</strong>可以提供：${matched.map(m => m.product).join('、')}
      </div>`;
    }
    html += `<h3 style="margin-top:12px">📋 匹配产品 - ${label}</h3>`;
    html += `<table class="rule-table" style="margin-top:8px">`;
    for (const m of matched) {
      const highlightedVal = m.value.replace(
        new RegExp(keywords.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
        '<span class="highlight">$&</span>'
      );
      html += `<tr><td style="font-weight:700;width:100px">${m.product}</td><td>${highlightedVal}</td></tr>`;
    }
    html += `</table>`;
    const unmatched = allProducts.filter(p => !matched.find(m => m.product === p));
    if (unmatched.length > 0 && matched.length > 0) {
      html += `<details style="margin-top:12px"><summary style="cursor:pointer;color:#999;font-size:13px">❌ 不满足条件的产品（${unmatched.length}个）</summary>`;
      html += `<table class="rule-table" style="margin-top:8px">`;
      for (const pu of unmatched) {
        const d = knowledgeBase[pu];
        const val = getByPath(d, targetField) || '未明确';
        html += `<tr><td style="font-weight:700">${pu}</td><td style="color:#999;font-size:12px">${val}</td></tr>`;
      }
      html += `</table></details>`;
    }
    return html;
  }
}

// 年龄解析：提取年龄上限，判断是否包含
function extractAgeInfo(ageStr, targetNum, operator) {
  // 匹配 "XX-YY周岁" 或 "XX-YY岁"
  const rangeMatch = ageStr.match(/(\d+)\s*[-~至]\s*(\d+)\s*[周]?岁/);
  let upper = null, inclusive = true;
  
  if (rangeMatch) {
    upper = parseInt(rangeMatch[2]);
  }
  // 也匹配 "≤60周岁"
  const leMatch = ageStr.match(/[≤<=]\s*(\d+)\s*[周]?岁/);
  if (leMatch && (upper === null || parseInt(leMatch[1]) < upper)) {
    upper = parseInt(leMatch[1]);
  }
  
  if (upper === null) return { match: false };
  
  // 检查是否 "不含XX周岁"
  if (ageStr.includes('不含' + upper + '周') || ageStr.includes('不含' + upper + '岁')) {
    inclusive = false;
  }
  
  let match;
  if (operator === '>=') {
    match = inclusive ? (upper >= targetNum) : (upper > targetNum);
  } else {
    match = inclusive ? (upper <= targetNum) : (upper < targetNum);
  }
  
  return { match, display: ageStr };
}

// 金额解析
function extractAmountInfo(amountStr, targetNum, operator) {
  const rangeMatch = amountStr.match(/(\d+)\s*[-~至]\s*(\d+)\s*万/);
  if (!rangeMatch) return { match: false };
  const upper = parseInt(rangeMatch[2]);
  let match;
  if (operator === '>=') {
    match = upper >= targetNum;
  } else {
    match = upper <= targetNum;
  }
  return { match, display: amountStr };
}

// 期限解析
function extractTermInfo(termStr, targetNum, operator) {
  const match1 = termStr.match(/(\d+)\s*期/);
  const match2 = termStr.match(/[≤<=]\s*(\d+)\s*期/);
  const maxTerm = match1 ? parseInt(match1[1]) : (match2 ? parseInt(match2[1]) : null);
  if (maxTerm === null) return { match: false };
  let match;
  if (operator === '>=') {
    match = maxTerm >= targetNum;
  } else {
    match = maxTerm <= targetNum;
  }
  return { match, display: termStr };
}

// 成数解析
function extractLtvInfo(ltvStr, targetNum, operator) {
  const match = ltvStr.match(/(\d+)\s*成/);
  if (!match) return { match: false };
  const max = parseInt(match[1]);
  let m;
  if (operator === '>=') {
    m = max >= targetNum;
  } else {
    m = max <= targetNum;
  }
  return { match: m, display: ltvStr };
}

function buildCrossProductAnswer(topic, query) {
  let html = '';
  const allProducts = Object.keys(knowledgeBase);
  const q = query.toLowerCase();

  // 辅助函数：按点路径取值
  function getByPath(obj, path) {
    const parts = path.split('.');
    let v = obj;
    for (const p of parts) { if (v == null) return null; v = v[p]; }
    return v;
  }

  // 辅助函数：从 other 字段提取特定子串
  function extractFromOther(text, keyword) {
    if (!text) return '未明确';
    const idx = text.indexOf(keyword);
    if (idx === -1) return '未明确';
    // 找到该关键词后的内容，到下一个分隔符为止
    let end = text.indexOf('；', idx);
    if (end === -1) end = text.indexOf(';', idx);
    if (end === -1) end = text.length;
    return text.substring(idx, end).trim();
  }

  // 跨产品字段映射表：topic → { label, path?, extractFromOther?, highlight?, special? }
  const fieldMap = {
    'zhixi':          { label: '直系亲属认定', path: 'zhixi' },
    'driverLicense':  { label: '驾照要求', path: 'driverLicense' },
    'phone':          { label: '手机号要求', path: 'phone' },
    'age':            { label: '年龄要求', path: 'age', highlight: true },
    'credit_bad':     { label: '征信不良记录', path: 'credit.bad' },
    'credit_current': { label: '当前逾期要求', path: 'credit.current' },
    'credit_debt':    { label: '征信负债限制', path: 'credit.debt' },
    'credit_white':   { label: '征信白户要求', path: 'credit.white' },
    'credit':         { label: '核心征信要求', path: null, special: 'creditAll' },
    'query':          { label: '征信查询次数', path: 'credit.query' },
    'income':         { label: '财力证明门槛', path: 'income', highlight: true },
    'transferCount':  { label: '过户次数限制', path: 'vehicle.transferCount' },
    'vehicle_age':    { label: '车龄/里程限制', path: null, special: 'vehicleAge' },
    'releaseMortgage':{ label: '解押要求', path: 'vehicle.releaseMortgage' },
    'ltv':            { label: '贷款成数', path: 'ltv' },
    'rate':           { label: '利率上限', path: 'rate' },
    'amount':         { label: '贷款金额范围', path: 'amount', highlight: true },
    'term':           { label: '贷款期限', path: 'term' },
    'industry':       { label: '禁入行业', path: 'industryBlacklist' },
    'residence':      { label: '常住认定', path: 'residence' },
    'insurance':      { label: '保险要求', path: 'vehicle.insurance' },
    'regions':        { label: '展业/禁入区域', path: 'regions' },
    'materials':      { label: '进件材料', path: 'materials' },
    'contact':        { label: '联系人要求', path: 'contact' },
    'valuation':      { label: '估值方式', path: 'valuation' },
    'holdTime':       { label: '车辆持有时长', path: 'vehicle.holdTime' },
    'dispute':        { label: '借贷纠纷规则', path: 'other', extract: '借贷纠纷' },
    'newEnergy':      { label: '新能源车准入', path: 'vehicle.newEnergy' },
    'fuel':           { label: '燃油车准入', path: 'vehicle.fuel' },
    'vehicle_type':   { label: '车辆准入（燃料类型）', path: null, special: 'vehicleType' },
    'ownership':      { label: '车辆权属要求', path: 'vehicle.ownership' },
    'relationProof':  { label: '关系证明要求', path: 'relationProof' },
  };

  // 1. 尝试精确匹配 topic
  if (topic && fieldMap[topic]) {
    const cfg = fieldMap[topic];
    html += `<h3 style="margin-top:16px">各产品${cfg.label}对比</h3>`;
    html += `<table class="rule-table" style="margin-top:8px">`;

    if (cfg.special === 'creditAll') {
      for (const p of allProducts) {
        const d = knowledgeBase[p];
        html += `<tr><td style="font-weight:700">${p}</td><td>
          白户: ${d.credit.white}<br>不良: ${d.credit.bad}<br>当前逾期: ${d.credit.current}<br>查询: ${d.credit.query}<br>负债: ${d.credit.debt}
        </td></tr>`;
      }
    } else if (cfg.special === 'vehicleAge') {
      for (const p of allProducts) {
        const d = knowledgeBase[p];
        html += `<tr><td style="font-weight:700">${p}</td><td>燃油：${d.vehicle.fuelAge}<br>新能源：${d.vehicle.evAge}</td></tr>`;
      }
    } else if (cfg.special === 'vehicleType') {
      for (const p of allProducts) {
        const d = knowledgeBase[p];
        html += `<tr><td style="font-weight:700">${p}</td><td>燃油：${d.vehicle.fuel}<br>新能源：${d.vehicle.newEnergy}</td></tr>`;
      }
    } else {
      for (const p of allProducts) {
        let val;
        if (cfg.extract) {
          val = extractFromOther(getByPath(knowledgeBase[p], cfg.path), cfg.extract);
        } else {
          val = getByPath(knowledgeBase[p], cfg.path);
        }
        if (val == null || val === '') val = '未明确';
        const h = cfg.highlight ? `<span class="highlight">${val}</span>` : val;
        html += `<tr><td style="font-weight:700">${p}</td><td>${h}</td></tr>`;
      }
    }
    html += `</table>`;
  }

  // 2. 如果没有匹配的 topic，尝试用 query 关键词匹配 fieldMap
  if (!html) {
    // 兜底：文档名关键词 → topic 映射（与 tryTextReverseFilter 中的 keywordToField 保持同步）
    const keywordToTopic = {
      '户口本': 'relationProof', '结婚证': 'relationProof', '出生证明': 'relationProof',
      '身份证': 'relationProof', '派出所证明': 'relationProof',
      '驾照': 'driverLicense', '驾驶证': 'driverLicense',
      '手机号': 'phone', '手机': 'phone',
    };
    if (!topic) {
      for (const [kw, t] of Object.entries(keywordToTopic)) {
        if (fuzzyIncludes(q, kw)) { topic = t; break; }
      }
    }
    for (const [key, cfg] of Object.entries(fieldMap)) {
      if (fuzzyIncludes(q, cfg.label) || fuzzyIncludes(q, key.replace('_',''))) {
        // 找到匹配的字段，生成对比表
        html += `<h3 style="margin-top:16px">各产品${cfg.label}对比</h3>`;
        html += `<table class="rule-table" style="margin-top:8px">`;
        
        if (cfg.special === 'creditAll') {
          for (const p of allProducts) {
            const d = knowledgeBase[p];
            html += `<tr><td style="font-weight:700">${p}</td><td>
              白户: ${d.credit.white}<br>不良: ${d.credit.bad}<br>当前逾期: ${d.credit.current}<br>查询: ${d.credit.query}<br>负债: ${d.credit.debt}
            </td></tr>`;
          }
        } else if (cfg.special === 'vehicleAge') {
          for (const p of allProducts) {
            const d = knowledgeBase[p];
            html += `<tr><td style="font-weight:700">${p}</td><td>燃油：${d.vehicle.fuelAge}<br>新能源：${d.vehicle.evAge}</td></tr>`;
          }
        } else if (cfg.special === 'vehicleType') {
          for (const p of allProducts) {
            const d = knowledgeBase[p];
            html += `<tr><td style="font-weight:700">${p}</td><td>燃油：${d.vehicle.fuel}<br>新能源：${d.vehicle.newEnergy}</td></tr>`;
          }
        } else if (topic === 'zhixi') {
          for (const p of allProducts) {
            const d = knowledgeBase[p];
            html += `<tr><td style="font-weight:700">${p}</td><td>${d.zhixi}${d.relationProof ? '<br><span style="color:#1890ff">关系证明：</span>' + d.relationProof : ''}</td></tr>`;
          }
        } else {
          for (const p of allProducts) {
            let val;
            if (cfg.extract) {
              val = extractFromOther(getByPath(knowledgeBase[p], cfg.path), cfg.extract);
            } else {
              val = getByPath(knowledgeBase[p], cfg.path);
            }
            if (val == null || val === '') val = '未明确';
            const h = cfg.highlight ? `<span class="highlight">${val}</span>` : val;
            html += `<tr><td style="font-weight:700">${p}</td><td>${h}</td></tr>`;
          }
        }
        html += `</table>`;
        break; // 只匹配第一个
      }
    }
  }

  // 3. 终极 fallback：在所有产品的字符串化内容中搜索
  if (!html) {
    html += `<h3 style="margin-top:16px">在所有产品中搜索 "${query}"</h3>`;
    let found = false;
    for (const p of allProducts) {
      const fullText = JSON.stringify(knowledgeBase[p]).toLowerCase();
      if (fullText.includes(q)) {
        found = true;
        html += `<div class="search-result">
          <strong>${p}</strong> 中包含相关内容
          <br><a href="#" data-action="selectProductLink" data-product="${p}" style="color:#1890ff;font-size:13px">→ 查看完整大纲</a>
        </div>`;
      }
    }
    if (!found) {
      html += `<div class="no-result">
        <p>未找到与 "<strong>${query}</strong>" 相关的跨产品信息。</p>
        <p style="font-size:13px;color:#999;margin-top:8px">建议：选择具体产品查看完整大纲，或换个关键词试试。支持的主题包括：直系亲属、驾照、年龄、征信、查询次数、负债、借贷纠纷、利率、金额、期限、禁入行业、保险、持有时长、过户、解押、常住认定、展业区域、进件材料 等。</p>
      </div>`;
    }
  }

  return html;
}

function quickCompare(topic) {
  const area = document.getElementById('contentArea');
  const query = topic;
  document.getElementById('searchInput').value = query;
  
  let html = `<div class="card"><h3>🔍 快速对比: ${topic}</h3>`;
  
  const allProducts = Object.keys(knowledgeBase);
  
  if (topic === '直系亲属认定') {
    html += `<table class="rule-table" style="margin-top:8px">`;
    for (const p of allProducts) {
      html += `<tr><td style="font-weight:700;width:100px">${p}</td><td>${knowledgeBase[p].zhixi}${knowledgeBase[p].relationProof ? '<br><span style="color:#1890ff">关系证明：</span>' + knowledgeBase[p].relationProof : ''}</td></tr>`;
    }
    html += `</table>`;
  } else if (topic === '驾照要求') {
    html += `<table class="rule-table" style="margin-top:8px">`;
    for (const p of allProducts) {
      html += `<tr><td style="font-weight:700;width:100px">${p}</td><td>${knowledgeBase[p].driverLicense}</td></tr>`;
    }
    html += `</table>`;
  } else if (topic === '手机号要求') {
    html += `<table class="rule-table" style="margin-top:8px">`;
    for (const p of allProducts) {
      html += `<tr><td style="font-weight:700;width:100px">${p}</td><td>${knowledgeBase[p].phone}</td></tr>`;
    }
    html += `</table>`;
  } else if (topic === '财力证明门槛') {
    html += `<table class="rule-table" style="margin-top:8px">`;
    for (const p of allProducts) {
      html += `<tr><td style="font-weight:700;width:100px">${p}</td><td>${knowledgeBase[p].income}</td></tr>`;
    }
    html += `</table>`;
  }
  
  html += `</div>`;
  area.innerHTML = html;
  
  // 快速对比内容也自动检测不确定性
  autoFlagFromAnswer(null, '对比:' + topic, topic, html, null);
}

// ============ 钉钉兼容：可视化错误显示 ============
async function submitFeedback() {
  const input = document.getElementById('feedbackInput');
  if (!input || !input.value.trim()) { alert('请输入问题描述'); return; }
  const text = input.value.trim();
  input.value = '';
  await addPendingToList({
    id: Date.now(),
    product: '手动反馈',
    query: text,
    topic: '手动提交',
    reasons: ['用户手动提交'],
    answerSnippet: text.substring(0, 300),
    dupKey: `manual|${Date.now()}`,
    solved: false,
    time: new Date().toLocaleString('zh-CN'),
    timestamp: Date.now()
  });
  await renderPendingList();
  if (!document.getElementById('pendingPanel').classList.contains('open')) {
    document.getElementById('pendingPanel').classList.add('open');
    document.getElementById('pendingOverlay').classList.add('show');
  }
}

function showError(msg) {
  const panel = document.getElementById('errorPanel');
  if (!panel) return;
  panel.style.display = 'block';
  panel.innerHTML = '<span>⚠️ ' + msg + '</span> <button class="error-close-btn" style="float:right;background:none;border:none;cursor:pointer;font-size:14px;padding:0 8px">✕</button>';
  // 关闭按钮用 DOM 事件绑定（避免内联 onclick）
  var btn = panel.querySelector('.error-close-btn');
  if (btn) btn.addEventListener('click', function() { panel.style.display = 'none'; });
}

// ============ 钉钉兼容：全局事件委托（替代内联 onclick/onkeyup） ============
document.addEventListener('click', function(e) {
  var target = e.target;
  // 向上查找带 data-action 的元素
  while (target && target !== document.body) {
    var action = target.getAttribute ? target.getAttribute('data-action') : null;
    if (action) {
      e.preventDefault();
      try {
        switch(action) {
          case 'selectProduct':
            selectProduct(target.getAttribute('data-product'));
            break;
          case 'selectProductLink':
            selectProduct(target.getAttribute('data-product'));
            break;
          case 'quickCompare':
            quickCompare(target.getAttribute('data-topic'));
            break;
          case 'doSearch':
            doSearch(target.getAttribute('data-query'));
            break;
          case 'togglePending':
            togglePendingPanel();
            break;
          case 'exportPending':
            exportPending();
            break;
          case 'clearSolvedPending':
            clearSolvedPending();
            break;
          case 'solveAllPending':
            solveAllPending();
            break;
          case 'solvePending':
            solvePending(parseInt(target.getAttribute('data-id')));
            break;
          case 'deletePending':
            deletePending(parseInt(target.getAttribute('data-id')));
            break;
          case 'submitFeedback':
            submitFeedback();
            break;
        }
      } catch(err) {
        showError('操作失败: ' + (err.message || err));
      }
      return;
    }
    target = target.parentElement;
  }
}, true);

// 搜索框键盘事件
document.addEventListener('keyup', function(e) {
  if (e.target.id === 'searchInput' && e.key === 'Enter') {
    doSearch(e.target.value);
  }
});

// ============ 全局错误捕获 ============
window.onerror = function(msg, url, line, col, err) {
  showError('JS错误: ' + msg + ' (行' + line + ')');
  return false;
};

// 初始化
(async function() {
try {
  renderProduct('all');
  await updatePendingBadge();
  console.log('风控大纲QA已就绪 (Supabase共享模式)');
} catch(e) {
  showError('初始化失败: ' + (e.message || e));
  document.getElementById('contentArea').innerHTML = '<div class="welcome"><h2>页面加载异常</h2><p>请尝试刷新页面或联系管理员</p><p style="font-size:12px;color:#cf1322">' + (e.message || e) + '</p></div>';
}
})();

// ============ 自动标记检测 ============
async function autoFlagFromAnswer(product, query, topic, answerHtml, productData) {
  // 1. 检查回答HTML中的不确定性标记
  const htmlReasons = detectUncertainty(answerHtml);
  
  // 2. 如果指定了产品和主题，直接检查知识库中对应字段
  const fieldReasons = [];
  if (productData && topic) {
    const fieldChecks = fieldToKnowledgeCheck(topic, productData);
    for (const [fieldName, value] of Object.entries(fieldChecks)) {
      if (checkFieldUncertainty(value)) {
        fieldReasons.push(`${fieldName}: ${value.substring(0, 60)}`);
      }
    }
  }
  
  // 3. 如果连主题都没匹配到，标记为"问题超出知识库范围"
  let allReasons = [...htmlReasons];
  if (fieldReasons.length > 0) {
    allReasons = [...allReasons, ...fieldReasons.map(r => `数据源: ${r}`)];
  }
  if (!topic && htmlReasons.length === 0 && fieldReasons.length === 0) {
    // 主题未识别 → 可能是知识库未覆盖的问题
    allReasons = ['未能在知识库中精确匹配此问题，建议人工确认'];
  }
  // 去重
  allReasons = [...new Set(allReasons)];
  
  if (allReasons.length === 0) return;
  
  const pending = await loadPending();
  const dupKey = `${product || '跨产品'}|${query}`;
  const exists = pending.find(p => p.dupKey === dupKey && !p.solved);
  if (exists) return;
  
  addPendingToList({
    id: Date.now(),
    product: product || '跨产品',
    query: query,
    topic: topic || '未识别',
    reasons: allReasons,
    answerSnippet: stripHtml(answerHtml).substring(0, 300),
    dupKey: dupKey,
    solved: false,
    time: new Date().toLocaleString('zh-CN'),
    timestamp: Date.now()
  });
}

function fieldToKnowledgeCheck(topic, d) {
  // 根据主题返回需要检查的知识库字段
  const map = {
    'zhixi': { '直系亲属认定': d.zhixi },
    'driverLicense': { '驾照要求': d.driverLicense },
    'phone': { '手机号要求': d.phone },
    'age': { '年龄要求': d.age },
    'query': { '征信查询次数': d.credit.query },
    'credit': { '征信要求': d.credit.bad + ' | ' + d.credit.query + ' | ' + d.credit.debt },
    'ltv': { '贷款成数': d.ltv },
    'rate': { '利率': d.rate },
    'amount': { '贷款金额': d.amount },
    'holdTime': { '车辆持有时长': d.vehicle.holdTime || '未明确' },
    'transferCount': { '过户次数': d.vehicle.transferCount || '未明确' },
    'releaseMortgage': { '解押要求': d.vehicle.releaseMortgage || '未明确' },
    'vehicle_age': { '燃油车龄': d.vehicle.fuelAge, '新能源车龄': d.vehicle.evAge },
    'insurance': { '保险要求': d.vehicle.insurance || '未明确' },
    'income': { '财力证明': d.income },
    'contact': { '联系人要求': d.contact || '未明确' },
    'regions': { '区域限制': d.regions },
    'residence': { '常住认定': d.residence },
    'industry': { '禁入行业': d.industryBlacklist },
  };
  return map[topic] || {};
}

function stripHtml(html) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || '';
}

// ============ 待确认面板管理 ============
async function togglePendingPanel() {
  const panel = document.getElementById('pendingPanel');
  const overlay = document.getElementById('pendingOverlay');
  const isOpen = panel.classList.contains('open');
  
  if (isOpen) {
    panel.classList.remove('open');
    overlay.classList.remove('show');
  } else {
    panel.classList.add('open');
    overlay.classList.add('show');
    await renderPendingList();
  }
}

async function renderPendingList() {
  const pending = await loadPending();
  const container = document.getElementById('pendingList');
  updatePendingBadge();
  
  if (pending.length === 0) {
    container.innerHTML = `<div class="pending-empty">
      <div class="icon">✅</div>
      <p>暂无待确认问题</p>
      <p style="font-size:12px;color:#bbb">当问答内容存在不确定性时，系统会自动标记并出现在这里</p>
    </div>`;
    return;
  }
  
  let html = '';
  for (const item of pending) {
    const solvedClass = item.solved ? ' solved' : '';
    const statusTag = item.solved 
      ? '<span class="tag-green" style="font-size:10px">已确认</span>'
      : '<span class="tag-red" style="font-size:10px">待处理</span>';
    
    html += `<div class="pending-item${solvedClass}">
      <div class="pi-header">
        <div>
          <span class="pi-product">${item.product}</span>
          ${statusTag}
        </div>
        <span class="pi-time">${item.time}</span>
      </div>
      <div class="pi-question">❓ ${escapeHtml(item.query)}</div>
      <div class="pi-issue">
        ${item.reasons.map(r => `<span class="detect-reason ${r.includes('数据源') ? 'missing' : 'uncertain'}">${escapeHtml(r)}</span>`).join(' ')}
      </div>
      <div class="pi-actions">
        ${!item.solved ? `<button class="pi-btn solve" data-action="solvePending" data-id="${item.id}">✓ 标记已确认</button>` : ''}
        <button class="pi-btn delete" data-action="deletePending" data-id="${item.id}">✕ 删除</button>
      </div>
    </div>`;
  }
  container.innerHTML = html;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

async function solvePending(id) {
  try { await sbAPI(`${SB_TABLE}?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ solved: true }) }); } catch(e) {}
  // 同步更新 localStorage
  try {
    const pending = _useMem ? JSON.parse(_memStore['rc_pending_questions'] || '[]') : JSON.parse(localStorage.getItem('rc_pending_questions') || '[]');
    const item = pending.find(p => p.id === id);
    if (item) { item.solved = true; item.solvedTime = new Date().toLocaleString('zh-CN'); }
    const str = JSON.stringify(pending);
    if (_useMem) _memStore['rc_pending_questions'] = str;
    else localStorage.setItem('rc_pending_questions', str);
  } catch(e) {}
  renderPendingList();
}

async function deletePending(id) {
  try { await sbAPI(`${SB_TABLE}?id=eq.${id}`, { method: 'DELETE' }); } catch(e) {}
  try {
    let pending = _useMem ? JSON.parse(_memStore['rc_pending_questions'] || '[]') : JSON.parse(localStorage.getItem('rc_pending_questions') || '[]');
    pending = pending.filter(p => p.id !== id);
    const str = JSON.stringify(pending);
    if (_useMem) _memStore['rc_pending_questions'] = str;
    else localStorage.setItem('rc_pending_questions', str);
  } catch(e) {}
  renderPendingList();
}

async function solveAllPending() {
  if (!confirm('确定将所有待处理问题标记为已确认？')) return;
  // Supabase: 批量更新未解决的
  try {
    const pending = await loadPending();
    const unsolved = pending.filter(p => !p.solved);
    for (const p of unsolved) {
      await sbAPI(`${SB_TABLE}?id=eq.${p.id}`, { method: 'PATCH', body: JSON.stringify({ solved: true }) });
    }
  } catch(e) {}
  // localStorage 同步
  try {
    const pending = _useMem ? JSON.parse(_memStore['rc_pending_questions'] || '[]') : JSON.parse(localStorage.getItem('rc_pending_questions') || '[]');
    const now = new Date().toLocaleString('zh-CN');
    pending.forEach(p => { if (!p.solved) { p.solved = true; p.solvedTime = now; } });
    const str = JSON.stringify(pending);
    if (_useMem) _memStore['rc_pending_questions'] = str;
    else localStorage.setItem('rc_pending_questions', str);
  } catch(e) {}
  renderPendingList();
}

async function clearSolvedPending() {
  const pending = await loadPending();
  const solved = pending.filter(p => p.solved);
  if (solved.length === 0) { alert('没有已确认的记录可清除'); return; }
  if (!confirm(`确定清除 ${solved.length} 条已确认记录？`)) return;
  // Supabase: 逐个删除
  try {
    for (const p of solved) {
      await sbAPI(`${SB_TABLE}?id=eq.${p.id}`, { method: 'DELETE' });
    }
  } catch(e) {}
  // localStorage 同步
  try {
    let pending = _useMem ? JSON.parse(_memStore['rc_pending_questions'] || '[]') : JSON.parse(localStorage.getItem('rc_pending_questions') || '[]');
    pending = pending.filter(p => !p.solved);
    const str = JSON.stringify(pending);
    if (_useMem) _memStore['rc_pending_questions'] = str;
    else localStorage.setItem('rc_pending_questions', str);
  } catch(e) {}
  renderPendingList();
}

async function exportPending() {
  const pending = await loadPending();
  if (pending.length === 0) { alert('没有待导出的记录'); return; }
  
  const exportData = pending.map(p => ({
    产品: p.product,
    问题: p.query,
    主题: p.topic,
    不确定原因: p.reasons,
    状态: p.solved ? '已确认' : '待处理',
    标记时间: p.time,
    确认时间: p.solvedTime || '-'
  }));
  
  const blob = new Blob([JSON.stringify(exportData, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `风控大纲_待确认问题_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}