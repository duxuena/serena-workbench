/* ============================================================
   Serena的工作台 — 单页应用
   数据：localStorage 本地缓存 + 云端同步（Gitee 私有仓库国内直连 / Supabase 可切换）
   ============================================================ */

(function () {
  "use strict";

  const STORAGE_KEY = "my_workbench_state_v1";
  const CONFIG_KEY = "my_workbench_sync_config_v1";
  const TABLE = "workbench_state";
  // 预填的 Supabase 项目信息（Publishable key 可公开，配合 RLS 与空间码隔离）
  const DEFAULT_SYNC_URL = "https://phpwseivxpznyqzcyqdv.supabase.co";
  const DEFAULT_SYNC_KEY = "sb_publishable_UjnlC2fjLN_eEqllGgWKrA_BOPBE3AF";
  const DEFAULT_SYNC_SPACE = "serena8863";
  // 国内直连后端（Gitee 私有仓库）：免 VPN，仓库所有者/仓库名/私人令牌由用户填入
  const GITEE_API = "https://gitee.com/api/v5";
  const DEFAULT_GITEE_BRANCH = "master";

  const HABIT_COLORS = ["#8b6fd1", "#3f8a67", "#b07a3e", "#c05d6b", "#5b7a48", "#4a80b5"];
  const HABIT_GROUPS = ["学习", "运动"];                 // 大类展示顺序
  const DURATION_OPTIONS = ["15min", "30min", "45min", "60min", "75min", "90min"];
  const DURATION_MINUTES = { "15min": 15, "30min": 30, "45min": 45, "60min": 60, "75min": 75, "90min": 90 };
  // 兼容旧版时长档位
  const LEGACY_DURATION = { "30min内": "15min", "30-60min": "45min", "60-90min": "75min", "90min以上": "90min" };
  function normalizeDuration(v) { return LEGACY_DURATION[v] || v; }

  /* ---------- Helpers ---------- */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function toDateStr(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function todayStr() { return toDateStr(new Date()); }
  function parseDate(s) {
    const p = String(s).split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function addDays(s, n) {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
  }
  function dayDiff(a, b) {
    return Math.round((parseDate(b) - parseDate(a)) / 86400000);
  }
  function weekdayCN(s) {
    return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][parseDate(s).getDay()];
  }
  function fmtDate(s) {
    if (!s) return "未设日期";
    const diff = dayDiff(todayStr(), s);
    if (diff === 0) return "今天";
    if (diff === 1) return "明天";
    if (diff === -1) return "昨天";
    const d = parseDate(s);
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + weekdayCN(s);
  }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* ---------- State ---------- */
  function defaultState() {
    return {
      version: 3,
      updatedAt: 0,
      todos: [],
      habits: [
        { id: uid(), name: "英语", group: "学习", color: HABIT_COLORS[0], createdAt: Date.now() },
        { id: uid(), name: "韩语", group: "学习", color: HABIT_COLORS[1], createdAt: Date.now() },
        { id: uid(), name: "瑜伽", group: "运动", color: HABIT_COLORS[1], createdAt: Date.now() },
        { id: uid(), name: "普拉提", group: "运动", color: HABIT_COLORS[3], createdAt: Date.now() },
        { id: uid(), name: "爵士舞", group: "运动", color: HABIT_COLORS[2], createdAt: Date.now() }
      ],
      checkins: {},
      insightCategories: [
        { id: uid(), name: "韩语语法", createdAt: Date.now() },
        { id: uid(), name: "英语表达", createdAt: Date.now() },
        { id: uid(), name: "经济新闻", createdAt: Date.now() }
      ],
      insights: [],
      // 身心手记
      journalLogs: [],         // { id, date, illness, period, sleepHours, sleepQuality, mood, note }
      periodRecords: [],       // { id, start, end }
      periodConfig: { cycleLen: 28, periodLen: 5 },
      milestones: [],          // { id, title, date, createdAt }
      hiddenFestivals: [],     // 用户隐藏的默认节日 key
      // 每日新闻
      news: [],                // { id, date, direction, title, summary, analysis, source, sourceUrl, learnedDates:[], createdAt }
      // 灵感收集
      inspirations: [],        // { id, type, title, url, note, status, createdAt }
      // 成长复盘
      retros: [],              // { id, periodType, label, good, improve, next, createdAt }
      // 复习回顾
      reviewPool: [],          // { id, sourceType, sourceId, title, content, box, due, lastGrade, history:[{date,grade}], addedAt }
      reviewLog: {},           // date -> { remember, fuzzy, forgot, total }
      autoQuizDays: {},        // date -> 当天已生成的自动提问数量（每天针对 insight / 新闻生成轻量提问）
      remindEnabled: true,     // 是否开启提醒（重要日子 / 心情 / 睡眠）
      remindLog: {},           // date -> { day0:1, day1:..., mood:1, sleep:1 } 当天已提醒标记,避免重复
      remindOpenedDate: "",    // 记录当天早上 6 点后首次打开 APP 的日期，用于晨间睡眠提醒
      dailyStats: {},          // date -> { openTodos, checked, due, news } 供「较昨日」对比
      aiConfig: { url: "", key: "", model: "" } // AI 复习点评配置，随云端同步，免每台设备重复输入
    };
  }

  function normalizeState(s) {
    s.todos = s.todos || [];
    s.habits = s.habits || [];
    s.checkins = s.checkins || {};
    s.insightCategories = s.insightCategories || [];
    s.insights = s.insights || [];
    s.journalLogs = s.journalLogs || [];
    s.periodRecords = s.periodRecords || [];
    s.periodConfig = s.periodConfig || { cycleLen: 28, periodLen: 5 };
    s.periodConfig.cycleLen = Number(s.periodConfig.cycleLen) || 28;
    s.periodConfig.periodLen = Number(s.periodConfig.periodLen) || 5;
    s.milestones = s.milestones || [];
    s.hiddenFestivals = s.hiddenFestivals || [];
    s.news = s.news || [];
    s.news.forEach(n => { if (!Array.isArray(n.learnedDates)) n.learnedDates = []; });
    s.inspirations = s.inspirations || [];
    s.retros = s.retros || [];
    s.reviewPool = s.reviewPool || [];
    s.reviewLog = s.reviewLog || {};
    s.autoQuizDays = s.autoQuizDays || {};
    if (s.remindEnabled === undefined) s.remindEnabled = true;
    s.remindLog = s.remindLog || {};
    s.remindOpenedDate = s.remindOpenedDate || "";
    s.dailyStats = s.dailyStats || {};
    s.aiConfig = s.aiConfig || { url: "", key: "", model: "" };
    // 兼容旧版打卡时长档位
    Object.keys(s.checkins).forEach(hid => {
      const map = s.checkins[hid] || {};
      Object.keys(map).forEach(ds => {
        if (typeof map[ds] === "string" && LEGACY_DURATION[map[ds]]) map[ds] = LEGACY_DURATION[map[ds]];
      });
    });
    // 兼容旧版待办：补归属开始日期（默认与截止日或录入日相同），旧「重要」迁移为 P1 优先级
    s.todos.forEach(t => {
      if (!t.startDate) t.startDate = t.date || todayStr();
      if (!t.priority) t.priority = t.important ? "P1" : "P2";
    });
    // 兼容旧版打卡数据：补大类，首次升级注入「运动」示例项目
    s.habits.forEach(hb => { if (!hb.group) hb.group = "学习"; });
    if ((s.version || 1) < 3) {
      const hasSport = s.habits.some(hb => hb.group === "运动");
      if (!hasSport) {
        const t = Date.now();
        ["瑜伽", "普拉提", "爵士舞"].forEach((name, idx) => {
          s.habits.push({ id: uid(), name, group: "运动", color: HABIT_COLORS[[1, 3, 2][idx]], createdAt: t + idx });
        });
      }
      s.version = 3;
    }
    return s;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return normalizeState(parsed);
      }
    } catch (e) { console.warn("读取本地数据失败", e); }
    const s = defaultState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    return s;
  }

  let state = loadState();
  let config = loadConfig();
  applyAiConfigFromState(); // 启动即从 state（含云端同步来的）恢复 AI Key
  // 升级兼容：旧版本把 Key 只存在 config（localStorage）里，state 尚无 aiConfig，
  // 首次启动时并入 state 并触发一次同步，从此云端也有备份
  if (config.aiKey && !state.aiConfig.key) {
    applyAiConfigToState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (syncEnabled()) markChanged();
  }
  const ui = {
    view: "todos",
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    calSelected: todayStr(),
    activeCat: "all",
    activeCluster: "all",
    insightSearch: "",
    journalTab: "daily",       // daily | period | days
    periodCalYear: new Date().getFullYear(),
    periodCalMonth: new Date().getMonth(),
    newsDirection: "全部",
    inspFilter: "all",         // all | want | doing | done
    retroPeriod: "week",       // week | month
    reviewTab: "session",      // session | pool
    reviewQueue: null,         // array of item ids for current session
    reviewIdx: 0,
    reviewResult: null,        // last grade result for feedback
    trendWeekOffset: 0,        // 心情/睡眠波动图周偏移（0 本周，-1 上周…）
    journalDailyTab: "record", // 状态记录子页：record（记录·碎碎念）| stats（统计）
    moodStatYear: new Date().getFullYear(),
    moodStatMode: "year",      // 年度心情统计：year 按年 | month 按月
    openHeatmap: {},           // habitId -> bool，点击「近3周打卡记录」才展开
    pickingDuration: {},       // habitId -> bool，是否展开 4 个时长档位
    expandedInsights: {},      // insightId -> bool，条目是否展开全部内容
    flashHabit: null           // 刚打卡的项目 id，用于播放动效
  };

  // 已知错误的旧凭据（截图误读导致），刷新时自动纠正，避免旧 localStorage 覆盖正确默认值
  const STALE_SYNC_URL = "https://phpwseivxpnzyqcyqdv.supabase.co";
  const STALE_SYNC_KEY = "sb_publishable_Ujn1C2fjLN_eEqllGgWkRA_BOPBE3AF";
  function loadConfig() {
    let corrected = false;
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      const c = raw ? JSON.parse(raw) : {};
      let url = (c.url || DEFAULT_SYNC_URL).trim().replace(/\/+$/, "");
      let key = (c.key || DEFAULT_SYNC_KEY).trim();
      if (url === STALE_SYNC_URL || url.indexOf("phpwseivxpnzyqcyqdv") >= 0) { url = DEFAULT_SYNC_URL; corrected = true; }
      if (key === STALE_SYNC_KEY) { key = DEFAULT_SYNC_KEY; corrected = true; }
      const cfg = {
        provider: c.provider === "gitee" ? "gitee" : "supabase",
        url: url,
        key: key,
        space: (c.space || DEFAULT_SYNC_SPACE).trim(),
        giteeOwner: (c.giteeOwner || "").trim(),
        giteeRepo: (c.giteeRepo || "").trim(),
        giteeToken: (c.giteeToken || "").trim(),
        giteeBranch: (c.giteeBranch || DEFAULT_GITEE_BRANCH).trim(),
        giteePath: (c.giteePath || "data/state.json").trim().replace(/^\/+/, ""),
        aiUrl: (c.aiUrl || "").trim().replace(/\/+$/, ""),
        aiKey: (c.aiKey || "").trim(),
        aiModel: (c.aiModel || "").trim()
      };
      if (corrected) localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
      return cfg;
    } catch (e) { return { provider: "supabase", url: DEFAULT_SYNC_URL, key: DEFAULT_SYNC_KEY, space: DEFAULT_SYNC_SPACE, giteeOwner: "", giteeRepo: "", giteeToken: "", giteeBranch: DEFAULT_GITEE_BRANCH, giteePath: "data/state.json", aiUrl: "", aiKey: "", aiModel: "" }; }
  }
  function saveConfig() { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)); }
  function isGitee() { return config.provider === "gitee"; }
  function syncEnabled() {
    return isGitee()
      ? !!(config.giteeOwner && config.giteeRepo && config.giteeToken)
      : !!(config.url && config.key && config.space);
  }
  function aiEnabled() { return !!(config.aiKey && config.aiUrl); }

  // AI 配置随云端 state 同步：一次输入，所有设备/重装后自动恢复，无需每天重输。
  // 从 state.aiConfig 回填到运行时 config（仅当云端/本地 state 有值时覆盖，避免空值清空已有 Key）。
  function applyAiConfigFromState() {
    const ac = state && state.aiConfig;
    if (!ac || !ac.key) return;
    let changed = false;
    if (config.aiUrl !== (ac.url || "")) { config.aiUrl = ac.url || ""; changed = true; }
    if (config.aiKey !== (ac.key || "")) { config.aiKey = ac.key || ""; changed = true; }
    if (config.aiModel !== (ac.model || "")) { config.aiModel = ac.model || ""; changed = true; }
    if (changed) saveConfig();
  }
  // 把运行时 config 的 AI 字段写入 state，确保随推送一起保存到云端。
  // 保护：仅当本机 config 有 Key 时才写入，绝不用空值覆盖云端已保存的 AI Key。
  function applyAiConfigToState() {
    if (!state) return;
    if (config.aiKey && config.aiUrl) {
      state.aiConfig = { url: config.aiUrl, key: config.aiKey, model: config.aiModel || "" };
    } else if (!state.aiConfig || !state.aiConfig.key) {
      state.aiConfig = { url: "", key: "", model: "" };
    }
  }

  /* ---------- Persistence & Sync ---------- */
  let syncStatus = "idle"; // idle | syncing | synced | error
  let syncMessage = "";
  let pushTimer = null;
  let syncBusy = false;    // 整个同步周期（拉取→比对→推送）串行互斥
  let syncQueued = false;  // 同步进行中又产生变更，结束后补跑一次
  let syncFailStreak = 0;  // 连续网络失败次数，用于退避自动重试（有上限）
  let syncRetryTimer = null;
  const LAST_SYNC_KEY = "my_workbench_last_sync_ok_v1";
  function lastSyncOkAt() { try { return Number(localStorage.getItem(LAST_SYNC_KEY)) || 0; } catch (e) { return 0; } }
  function markSyncOk() {
    syncFailStreak = 0;
    clearTimeout(syncRetryTimer); syncRetryTimer = null;
    try { localStorage.setItem(LAST_SYNC_KEY, String(Date.now())); } catch (e) {}
  }
  function localHasPending() {
    // 本机有未同步改动：上次改动时间晚于上次成功同步时间
    return (state.updatedAt || 0) > lastSyncOkAt();
  }
  let deferredInstallPrompt = null;

  function setSyncStatus(status, message) {
    syncStatus = status;
    syncMessage = message || "";
    const dot = document.getElementById("syncDot");
    const label = document.getElementById("syncLabel");
    if (!dot || !label) return;
    dot.className = "sync-dot " + (status === "synced" ? "synced" : status === "syncing" ? "syncing" : status === "error" ? "error" : "");
    label.textContent = !syncEnabled() ? "仅本地保存"
      : status === "synced" ? "已云同步"
      : status === "syncing" ? "同步中…"
      : status === "error" ? "同步失败" : "云端已连接";
  }

  // 判断一份 state 是否含有真实用户数据（区别于刚初始化的空默认状态）。
  // 用于防止「新设备空数据覆盖云端真实数据」的灾难。
  function hasUserData(s) {
    if (!s || typeof s !== "object") return false;
    // news 为自动抓取的每日新闻，不计入用户真实数据（否则新设备打开自动写新闻会误判为有数据）
    const lists = ["todos", "insights", "journalLogs", "periodRecords", "milestones",
                   "inspirations", "retros", "reviewPool"];
    for (const k of lists) {
      if (Array.isArray(s[k]) && s[k].length > 0) return true;
    }
    if (s.checkins && Object.keys(s.checkins).some(h => {
      const m = s.checkins[h];
      return m && Object.keys(m).length > 0;
    })) return true;
    if (s.reviewLog && Object.keys(s.reviewLog).length > 0) return true;
    // 注意：dailyStats / remindLog / autoQuizDays 为每天打开自动生成的元数据，
    // 不计入「用户真实数据」，否则新设备一打开就会被误判为有数据而推空壳覆盖云端。
    return false;
  }

  // 粗略衡量一份 state 中「真实用户数据」的规模，用于检测疑似数据丢失的推送
  function dataWeight(s) {
    if (!s || typeof s !== "object") return 0;
    const lists = ["todos", "insights", "journalLogs", "periodRecords", "milestones",
                   "inspirations", "retros", "reviewPool"];
    let n = 0;
    for (const k of lists) if (Array.isArray(s[k])) n += s[k].length;
    if (s.checkins) for (const h in s.checkins) n += Object.keys(s.checkins[h] || {}).length;
    if (s.reviewLog) n += Object.keys(s.reviewLog).length;
    return n;
  }

  // 按 id 合并多个数组：并集去重，同 id 取创建/添加时间较新的一份，
  // 并合并 learnedDates / history 等追加型数组，绝不丢任一端的新增条目。
  function mergeArrById(...lists) {
    const m = new Map();
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const key = String(item.id);
        const prev = m.get(key);
        if (!prev) { m.set(key, Object.assign({}, item)); continue; }
        const pt = Number(prev.createdAt || prev.addedAt || prev.date || 0);
        const it = Number(item.createdAt || item.addedAt || item.date || 0);
        const win = it >= pt ? item : prev;
        const lose = it >= pt ? prev : item;
        const merged = Object.assign({}, win);
        if (Array.isArray(win.learnedDates) || Array.isArray(lose.learnedDates)) {
          merged.learnedDates = Array.from(new Set((win.learnedDates || []).concat(lose.learnedDates || [])));
        }
        if (Array.isArray(win.history) || Array.isArray(lose.history)) {
          const seen = new Set((win.history || []).map(h => JSON.stringify(h)));
          merged.history = (win.history || []).concat((lose.history || []).filter(h => !seen.has(JSON.stringify(h))));
        }
        m.set(key, merged);
      }
    }
    return Array.from(m.values());
  }
  // 合并打卡表 { habitId: { date: duration } }：按日期取并集，任一端的新打卡都保留
  function mergeCheckins(...maps) {
    const out = {};
    for (const mp of maps) {
      if (!mp || typeof mp !== "object") continue;
      for (const hid in mp) {
        const dayMap = mp[hid];
        if (!dayMap || typeof dayMap !== "object") continue;
        if (!out[hid]) out[hid] = {};
        for (const ds in dayMap) {
          const v = dayMap[ds];
          if (v !== undefined && v !== null && v !== "") out[hid][ds] = v;
        }
      }
    }
    return out;
  }
  // 合并「日期 -> 对象」字典（reviewLog / remindLog / dailyStats）：同日期字段互补合并
  function mergeDateMap(...maps) {
    const out = {};
    for (const mp of maps) {
      if (!mp || typeof mp !== "object") continue;
      for (const ds in mp) {
        const v = mp[ds];
        if (!v || typeof v !== "object") continue;
        out[ds] = Object.assign({}, out[ds] || {}, v);
      }
    }
    return out;
  }
  // 合并「日期 -> 数字」字典（autoQuizDays）：同日期取较大值
  function mergeDateNum(...maps) {
    const out = {};
    for (const mp of maps) {
      if (!mp || typeof mp !== "object") continue;
      for (const ds in mp) out[ds] = Math.max(Number(out[ds]) || 0, Number(mp[ds]) || 0);
    }
    return out;
  }
  // 全字段并集合并多份 state：用于一键迁移，保证手机端与云端各自的新增一条不丢。
  // 冲突时以 updatedAt 较新的一份为主配置，其余追加型数据一律取并集。
  function mergeStates(...statesList) {
    const valid = statesList.filter(s => s && typeof s === "object").map(s => normalizeState(JSON.parse(JSON.stringify(s))));
    if (!valid.length) return defaultState();
    const primary = valid.reduce((a, b) => ((b.updatedAt || 0) > (a.updatedAt || 0)) ? b : a, valid[0]);
    const out = Object.assign({}, primary);
    const idLists = ["todos", "habits", "insightCategories", "insights", "journalLogs",
                     "periodRecords", "milestones", "inspirations", "retros", "reviewPool", "news"];
    for (const k of idLists) out[k] = mergeArrById(...valid.map(s => s[k]));
    out.hiddenFestivals = Array.from(new Set(valid.reduce((acc, s) => acc.concat(s.hiddenFestivals || []), [])));
    out.checkins = mergeCheckins(...valid.map(s => s.checkins));
    out.reviewLog = mergeDateMap(...valid.map(s => s.reviewLog));
    out.remindLog = mergeDateMap(...valid.map(s => s.remindLog));
    out.dailyStats = mergeDateMap(...valid.map(s => s.dailyStats));
    out.autoQuizDays = mergeDateNum(...valid.map(s => s.autoQuizDays));
    out.periodConfig = Object.assign({}, primary.periodConfig || { cycleLen: 28, periodLen: 5 });
    // AI Key：优先取非空的那份，绝不用空配置抹掉云端已保存的 Key
    const aiWithKey = valid.find(s => s.aiConfig && s.aiConfig.key) || primary;
    out.aiConfig = Object.assign({ url: "", key: "", model: "" }, aiWithKey.aiConfig || {});
    out.updatedAt = Math.max(...valid.map(s => Number(s.updatedAt) || 0));
    return normalizeState(out);
  }
  // 检测本地是否含有云端完全不存在的新增条目（含待办/见解/手记/打卡日期等）。
  // 用于日常同步拉取前判断：若本地有独有新增，绝不直接覆盖，必须先合并。
  function hasLocalOnlyData(local, remote) {
    if (!local || !remote) return false;
    const idLists = ["todos", "insights", "journalLogs", "periodRecords", "milestones",
                     "inspirations", "retros", "reviewPool", "habits", "insightCategories"];
    for (const k of idLists) {
      const rIds = new Set((remote[k] || []).map(x => String(x && x.id)));
      if ((local[k] || []).some(x => x && !rIds.has(String(x.id)))) return true;
    }
    if (local.checkins) {
      for (const hid in local.checkins) {
        const rm = remote.checkins && remote.checkins[hid] || {};
        if (Object.keys(local.checkins[hid] || {}).some(ds => !(ds in rm))) return true;
      }
    }
    return false;
  }

  function markChanged() {
    state.updatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (syncEnabled()) {
      setSyncStatus("syncing");
      clearTimeout(pushTimer);
      // 不直接 push，统一走 syncNow（先拉后比对），避免空/旧本地覆盖云端
      pushTimer = setTimeout(() => syncNow(false), 350);
    }
  }

  function syncHeaders() {
    if (isGitee()) return {}; // Gitee 通过 access_token 查询参数鉴权（见 giteeContentsUrl）
    // 新版 sb_publishable_ / sb_secret_ 密钥不是 JWT，只能放 apikey 头；
    // 若同时放进 Authorization: Bearer，Supabase 会因「非 JWT」拒绝请求（401）。
    // 仅旧版 eyJ 开头的 anon/service_role JWT 才需要 Authorization: Bearer。
    const headers = { "apikey": config.key, "Content-Type": "application/json" };
    if (/^eyJ/.test(config.key)) headers["Authorization"] = "Bearer " + config.key;
    return headers;
  }
  function providerName() { return isGitee() ? "Gitee 私有仓库" : "Supabase"; }

  async function syncError(res, action) {
    let detail = "";
    try {
      const j = await res.json();
      detail = (j && (j.message || j.error || j.hint)) || "";
    } catch (e) {}
    let tip = "";
    if (isGitee()) {
      tip = res.status === 401 || res.status === 403
        ? "（私人令牌无效或缺少仓库读写权限：请在 Gitee「设置 → 私人令牌」勾选 repo 权限后重新生成并填入）"
        : res.status === 404
        ? "（找不到仓库或文件：请核对 Gitee 用户名、仓库名、分支与文件名，并确认仓库已创建）"
        : (res.status === 400 || res.status === 409 || res.status === 422)
        ? "（提交被拒绝：可能是分支名或 sha 冲突，请点「立即同步」重试）"
        : "";
    } else {
      tip = res.status === 401 || res.status === 403
        ? "（Key 无效：请从 Supabase API Keys 页重新复制 Publishable key 覆盖）"
        : res.status === 404
        ? "（找不到表：请在 Supabase SQL Editor 运行建表 SQL）"
        : res.status === 406
        ? "（表权限：请确认已启用 RLS 并建好 3 条策略）"
        : (res.status === 42501 || (detail && detail.indexOf("permission denied") >= 0))
        ? "（表未授权：请在 Supabase SQL Editor 运行 grant select, insert, update on public.workbench_state to anon;）"
        : "";
    }
    return new Error(action + " HTTP " + res.status + (detail ? " · " + detail : "") + tip);
  }

  // 带超时与自动重试的 fetch：
  // 网络半开/偶发抖动时重试，避免一次波动就报「无法连接」；同时避免 syncBusy 永久卡死。
  // 仅对网络类错误（超时/断连）重试，HTTP 4xx/5xx 不重试（立刻交由 syncError 给出准确提示）。
  async function fetchWithTimeout(url, opts, ms, retries) {
    const tries = (retries == null ? 2 : retries) + 1; // 默认最多 3 次尝试
    let lastErr = null;
    for (let i = 0; i < tries; i++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), ms || 12000);
      try {
        return await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
      } catch (e) {
        if (e && e.name === "AbortError") lastErr = new Error("网络超时，请稍后重试");
        else lastErr = e;
        if (i < tries - 1) {
          // 短暂退避后再试，越往后间隔越长
          await new Promise(r => setTimeout(r, 600 * (i + 1)));
          continue;
        }
        throw lastErr;
      } finally { clearTimeout(t); }
    }
    throw lastErr;
  }

  // 区分网络错误的具体原因，便于用户判断是本机网络/代理问题还是服务端问题
  function networkFailMessage(e) {
    const msg = (e && e.message) || "";
    const p = providerName();
    if (msg.indexOf("超时") >= 0) return "连接 " + p + " 超时（网络较慢，已自动重试多次），请检查网络后点「立即同步」";
    return isGitee()
      ? "网络无法连接 " + p + "（请检查本机网络，已自动重试）"
      : "网络无法连接 Supabase（海外服务器，国内直连常不稳定）。请在「设置与同步」切换到「国内云 · Gitee 私有仓库」，免 VPN 即可同步";
  }

  // ---------- Gitee 私有仓库：Contents API（UTF-8 base64，sha 乐观锁） ----------
  function giteeContentsUrl() {
    const path = (config.giteePath || "data/state.json").split("/").map(encodeURIComponent).join("/");
    return GITEE_API + "/repos/" + encodeURIComponent(config.giteeOwner) + "/" + encodeURIComponent(config.giteeRepo)
      + "/contents/" + path + "?access_token=" + encodeURIComponent(config.giteeToken)
      + "&ref=" + encodeURIComponent(config.giteeBranch || DEFAULT_GITEE_BRANCH);
  }
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function base64ToUtf8(b64) {
    const bin = atob(String(b64).replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  // 读取仓库中的状态文件；404 表示文件尚不存在（首次使用），不视为错误
  async function giteeFetchFile() {
    let res;
    try {
      res = await fetchWithTimeout(giteeContentsUrl(), { headers: syncHeaders() }, 12000, 2);
    } catch (e) {
      throw new Error(networkFailMessage(e));
    }
    if (res.status === 404) return { status: 404, data: null, sha: "" };
    if (!res.ok) throw await syncError(res, "拉取失败");
    const j = await res.json();
    if (!j || typeof j.content !== "string") return { status: 200, data: null, sha: j && j.sha ? j.sha : "" };
    let data;
    try { data = JSON.parse(base64ToUtf8(j.content)); }
    catch (e) { throw new Error("云端文件内容解析失败，请检查仓库中的 " + config.giteePath); }
    return { status: 200, data: data, sha: j.sha || "" };
  }

  async function pullState() {
    if (isGitee()) {
      // giteeFetchFile 已对网络错误/HTTP 错误给出准确提示，直接透传
      const f = await giteeFetchFile();
      return f.data ? { data: f.data, sha: f.sha } : null;
    }
    let res;
    try {
      res = await fetchWithTimeout(
        config.url + "/rest/v1/" + TABLE + "?space_code=eq." + encodeURIComponent(config.space) + "&select=data,updated_at",
        { headers: syncHeaders() }, 12000, 2
      );
    } catch (e) {
      throw new Error(networkFailMessage(e));
    }
    if (!res.ok) throw await syncError(res, "拉取失败");
    const rows = await res.json();
    return rows && rows.length && rows[0].data ? rows[0] : null;
  }

  // 仅在 syncNow 的互斥周期内调用；执行前二次校验，绝不推送空本地覆盖云端
  async function pushState() {
    applyAiConfigToState(); // 推送前把本机 AI 配置并入 state，一并同步到云端
    let res;
    try {
      if (isGitee()) {
        // 先查当前文件 sha：有则 PUT 更新（带 sha 乐观锁），无则 POST 新建
        const cur = await giteeFetchFile();
        const body = new URLSearchParams();
        body.set("access_token", config.giteeToken);
        body.set("content", utf8ToBase64(JSON.stringify(state)));
        body.set("message", "workbench sync " + new Date().toISOString());
        body.set("branch", config.giteeBranch || DEFAULT_GITEE_BRANCH);
        if (cur.sha) body.set("sha", cur.sha);
        try {
          res = await fetchWithTimeout(giteeContentsUrl(), {
            method: cur.sha ? "PUT" : "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: body.toString()
          }, 15000, 2);
        } catch (e) {
          throw new Error(networkFailMessage(e));
        }
      } else {
        res = await fetchWithTimeout(config.url + "/rest/v1/" + TABLE, {
          method: "POST",
          headers: Object.assign(syncHeaders(), { "Prefer": "resolution=merge-duplicates,return=minimal" }),
          body: JSON.stringify({
            space_code: config.space,
            data: state,
            updated_at: new Date().toISOString()
          })
        }, 12000, 2);
      }
    } catch (e) {
      if (e && e.message && (e.message.indexOf("网络") >= 0 || e.message.indexOf("超时") >= 0)) throw new Error(networkFailMessage(e));
      throw e;
    }
    if (!res.ok) throw await syncError(res, "推送失败");
    setSyncStatus("synced");
  }

  async function syncNow(showToast) {
    if (!syncEnabled()) {
      if (showToast) toast("尚未配置云端同步，请先在「设置与同步」填写");
      return;
    }
    if (syncBusy) { syncQueued = true; return; }
    syncBusy = true;
    clearTimeout(pushTimer);
    setSyncStatus("syncing");
    try {
      // 拉取失败（网络/权限）直接报错，绝不进入推送分支
      const remote = await pullState();
      const remoteState = remote ? normalizeState(remote.data) : null;
      const remoteTs = (remoteState && remoteState.updatedAt) || 0;
      const localTs = state.updatedAt || 0;
      const localHas = hasUserData(state);
      const remoteHas = remoteState ? hasUserData(remoteState) : false;

      let decision;
      if (!remoteState) {
        // 云端无该空间记录：仅当本地有真实数据时才首次推送，防推空
        decision = localHas ? "push" : "none";
      } else if (!localHas && remoteHas) {
        // 关键防护：本地空、云端有数据 → 永远拉取，绝不用新设备空状态覆盖云端
        decision = "pull";
      } else if (localHas && !remoteHas) {
        // 云端被清空/无有效数据、本地有数据 → 推送恢复
        decision = "push";
      } else if (remoteTs > localTs) {
        decision = "pull";
      } else if (localTs > remoteTs) {
        decision = "push";
      } else {
        decision = "none";
      }

      // 最后一道保险：本地数据量明显少于云端时，绝不推送覆盖云端完整数据。
      // 典型场景：某台设备残留少量旧/空数据但时间戳更新，一点同步就把云端真数据冲掉。
      if (decision === "push" && remoteState) {
        const lw = dataWeight(state), rw = dataWeight(remoteState);
        if (rw > 0 && lw < rw * 0.5 && (rw - lw) >= 4) {
          decision = "pull";
          console.warn("已阻止一次疑似数据丢失的推送，改为拉取云端数据：本地", lw, "云端", rw);
        }
      }

      if (decision === "pull") {
        // 防覆盖铁律升级：若本地有云端没有的新增条目（如手机刚记的打卡/insight），
        // 绝不直接覆盖，先把本地与云端并集合并再推送，保证两边新增一条不丢。
        if (localHas && remoteHas && hasLocalOnlyData(state, remoteState)) {
          state = mergeStates(state, remoteState);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          applyAiConfigFromState();
          render();
          await pushState();
          console.warn("检测到本地独有新增，已合并本地与云端并同步，未覆盖本地数据");
        } else {
          state = remoteState;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          applyAiConfigFromState(); // 云端拉取后回填 AI Key，换设备/重装自动恢复
          render();
          setSyncStatus("synced");
        }
      } else if (decision === "push") {
        // 对称保护：若云端有本地没有的新增条目，先合并再推送，避免反向覆盖云端
        if (remoteState && remoteHas && hasLocalOnlyData(remoteState, state)) {
          state = mergeStates(state, remoteState);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          applyAiConfigFromState();
          render();
        }
        await pushState();
      } else {
        setSyncStatus("synced");
      }
      markSyncOk();
      if (showToast) toast("已与云端同步");
    } catch (e) {
      console.warn("同步失败", e);
      setSyncStatus("error", e.message);
      if (showToast) toast("同步失败：" + e.message);
      // 网络类错误自动退避重试（最多 3 次：5s / 12s / 25s），避免一次代理/网络抖动后一直停在失败态
      if (e && (e.message.indexOf("网络") >= 0 || e.message.indexOf("超时") >= 0)) {
        syncFailStreak = Math.min(syncFailStreak + 1, 3);
        const delay = [0, 5000, 12000, 25000][syncFailStreak];
        clearTimeout(syncRetryTimer);
        syncRetryTimer = setTimeout(() => {
          syncRetryTimer = null;
          if (syncEnabled() && document.visibilityState === "visible") syncNow(false);
        }, delay);
      }
    } finally {
      syncBusy = false;
      if (syncQueued) {
        syncQueued = false;
        setTimeout(() => syncNow(false), 60);
      }
    }
  }

  // 从 Supabase 读取一份 state（用于首次迁移基线，不依赖当前 provider）
  async function readSupabaseBaseline(cfg) {
    const headers = { "apikey": cfg.key, "Content-Type": "application/json" };
    if (/^eyJ/.test(cfg.key)) headers["Authorization"] = "Bearer " + cfg.key;
    // 仅用于迁移时补取旧基线；国内连不上 Supabase 时快速失败，避免切换被拖慢 30+ 秒
    const res = await fetchWithTimeout(
      cfg.url + "/rest/v1/" + TABLE + "?space_code=eq." + encodeURIComponent(cfg.space) + "&select=data,updated_at",
      { headers: headers }, 4000, 0
    );
    if (!res.ok) return null;
    const rows = await res.json();
    return rows && rows.length && rows[0].data ? normalizeState(rows[0].data) : null;
  }

  // 一键切换到 Gitee 私有仓库并迁移数据：
  // 收集「本机 + Supabase 云端 + Gitee 云端」三份数据，做全字段并集合并后写入 Gitee，
  // 保证手机端尚未同步的新增与云端数据都一条不丢（绝不二选一覆盖）。成功后切换 provider，
  // 之后自动同步全部走国内直连。
  async function switchToGitee(owner, repo, token, branch, path) {
    const prevConfig = Object.assign({}, config);
    const candidates = [];
    if (hasUserData(state)) candidates.push(state);
    try {
      const sb = await readSupabaseBaseline(prevConfig);
      if (sb && hasUserData(sb)) candidates.push(sb);
    } catch (e) { console.warn("迁移读取 Supabase 基线失败（不影响切换）", e); }

    // 临时切到 Gitee 配置，读取目标仓库已有数据（若有）
    config.provider = "gitee";
    config.giteeOwner = owner;
    config.giteeRepo = repo;
    config.giteeToken = token;
    config.giteeBranch = (branch || DEFAULT_GITEE_BRANCH).trim();
    config.giteePath = (path || "data/state.json").trim().replace(/^\/+/, "");
    try {
      const f = await giteeFetchFile();
      if (f.data && hasUserData(f.data)) candidates.push(normalizeState(f.data));
    } catch (e) { console.warn("迁移读取 Gitee 失败（将作为新空间初始化）", e); }

    // 全部并集合并：手机端新增 + 云端数据都保留，谁也不覆盖谁
    const merged = candidates.length ? mergeStates(...candidates) : state;
    const localWeight = dataWeight(state);
    const mergedWeight = dataWeight(merged);

    try {
      state = merged;
      applyAiConfigToState();
      await pushState();
      saveConfig();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      markSyncOk();
      render();
      setSyncStatus("synced");
      return { ok: true, weight: mergedWeight, localWeight: localWeight, gained: mergedWeight - localWeight };
    } catch (e) {
      // 推送失败则回滚配置，避免卡在半切换状态；本机数据未动
      config = prevConfig;
      saveConfig();
      setSyncStatus("error", e.message);
      throw e;
    }
  }

  // 切回 Supabase（保留回退能力），同样全字段并集合并后写入 Supabase
  async function switchToSupabase() {
    const prevConfig = Object.assign({}, config);
    const candidates = [];
    if (hasUserData(state)) candidates.push(state);
    try {
      const sb = await readSupabaseBaseline(prevConfig);
      if (sb && hasUserData(sb)) candidates.push(sb);
    } catch (e) { console.warn("切回时读取 Supabase 失败", e); }
    if (prevConfig.provider === "gitee") {
      try {
        const f = await giteeFetchFile();
        if (f.data && hasUserData(f.data)) candidates.push(normalizeState(f.data));
      } catch (e) { console.warn("切回时读取 Gitee 失败", e); }
    }
    const merged = candidates.length ? mergeStates(...candidates) : state;
    config.provider = "supabase";
    try {
      state = merged;
      applyAiConfigToState();
      await pushState();
      saveConfig();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      markSyncOk();
      render();
      setSyncStatus("synced");
    } catch (e) {
      config = prevConfig;
      saveConfig();
      setSyncStatus("error", e.message);
      throw e;
    }
  }

  // 定时轮询 & 回到前台 / 网络恢复时同步
  setInterval(() => { if (syncEnabled() && document.visibilityState === "visible") syncNow(false); }, 25000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && syncEnabled()) syncNow(false);
  });
  window.addEventListener("online", () => {
    if (syncEnabled()) syncNow(false);
  });
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) { state = loadState(); render(); }
  });

  /* ---------- Derived ---------- */
  function streakOf(habitId) {
    const map = state.checkins[habitId] || {};
    const today = todayStr();
    let cur = map[today] ? today : addDays(today, -1);
    if (!map[cur]) return 0;
    let n = 0;
    while (map[cur]) { n++; cur = addDays(cur, -1); }
    return n;
  }
  function totalOf(habitId) {
    return Object.keys(state.checkins[habitId] || {}).length;
  }
  // 累计时长（分钟）
  function minutesOf(habitId) {
    const map = state.checkins[habitId] || {};
    let mins = 0;
    Object.values(map).forEach(rec => {
      if (typeof rec === "string") mins += (DURATION_MINUTES[normalizeDuration(rec)] || 0);
    });
    return mins;
  }
  function fmtMinutes(mins) {
    if (!mins) return "0 分钟";
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h && m) return h + " 小时 " + m + " 分";
    if (h) return h + " 小时";
    return m + " 分钟";
  }
  // 把时长文本里的数字包成强调 span，与汉字区分
  function hlNums(text) {
    return esc(text).replace(/(\d+)/g, '<b class="sub-num">$1</b>');
  }
  function groupMinutes(group) {
    return state.habits.filter(h => (h.group || "学习") === group).reduce((s, h) => s + minutesOf(h.id), 0);
  }
  // 待办优先级：P0 最高 → P3 最低
  const PRIORITY_LEVELS = ["P0", "P1", "P2", "P3"];
  const PRIORITY_META = {
    P0: { label: "紧急重要", color: "#c4564e", soft: "#fbecea" },
    P1: { label: "重要", color: "#d9932a", soft: "#fdf5e6" },
    P2: { label: "常规", color: "#8b6fd1", soft: "#f1ecfb" },
    P3: { label: "低", color: "#9d96b0", soft: "#f3f2f7" }
  };
  function todoPriority(t) { return PRIORITY_META[t.priority] ? t.priority : "P2"; }
  function priorityRank(t) { const i = PRIORITY_LEVELS.indexOf(todoPriority(t)); return i === -1 ? 3 : i; }
  // 待办排序：优先级由高到低 → 未完成优先 → 截止日升序 → 创建时间
  function compareTodos(a, b) {
    const ra = priorityRank(a), rb = priorityRank(b);
    if (ra !== rb) return ra - rb;
    if (!!a.done !== !!b.done) return a.done ? 1 : -1;
    const da = a.date || "9999-99-99", db = b.date || "9999-99-99";
    if (da !== db) return da < db ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }
  // 待办：归属开始日、截止日、跨度天数与进度
  function todoStart(t) { return t.startDate || (t.createdAt ? toDateStr(new Date(t.createdAt)) : todayStr()); }
  function todoEnd(t) { return t.date || todoStart(t); }
  // 统计栏口径：存在已过去、应执行却至今仍未完成的任务（含跨天任务）
  function todoMissed(t) { return !t.done && todoStart(t) < todayStr(); }
  // 逐日独立判定某一天是否「未完成」：
  // 今天尚未结束，不能判定今天；只有已经过去的日子（day < 今天）才判定，
  // 且只依据这一天本身是否在任务跨度内、任务至今是否完成，
  // 昨天没完成不连带影响明天对今天的判断。
  function todoMissedOn(t, day) {
    return !t.done && day < todayStr() && day >= todoStart(t) && day <= todoEnd(t);
  }
  function todoSpan(t) {
    const s = todoStart(t), e = todoEnd(t);
    return Math.max(1, dayDiff(s, e) + 1);
  }
  function todoProgress(t, atDate) {
    const s = todoStart(t), e = todoEnd(t), d = atDate || todayStr();
    const span = todoSpan(t);
    const passed = Math.min(span, Math.max(1, dayDiff(s, d) + 1));
    return { passed, span, pct: Math.round(passed / span * 100), multi: span > 1 };
  }
  // 某天是否应显示该待办：严格只显示日期跨度覆盖该日的任务（开始日 ≤ 该日 ≤ 截止日）。
  // 逾期未完成任务不再塞进「今天」的当日待办列表，避免非今日任务混入造成错乱；
  // 它们仍通过顶部「未完成 N」统计、以及点击对应历史日期时的「未完成」标记来体现。
  function todoOnDate(t, ds) {
    const s = todoStart(t), e = todoEnd(t);
    return ds >= s && ds <= e;
  }
  function todosOn(date) {
    return state.todos.filter(t => todoOnDate(t, date)).sort(compareTodos);
  }
  function catById(id) {
    return state.insightCategories.find(c => c.id === id);
  }

  /* ---------- Derived: Review (Ebbinghaus) ---------- */
  const EBB_INTERVALS = [1, 2, 4, 7, 15, 30, 60];
  function dueReviewItems() {
    const today = todayStr();
    return state.reviewPool.filter(p => !p.due || p.due <= today)
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (a.addedAt || 0) - (b.addedAt || 0));
  }
  function dueReviewCount() { return dueReviewItems().length; }
  function reviewStats() {
    let total = 0, remember = 0, fuzzy = 0, forgot = 0;
    Object.values(state.reviewLog).forEach(d => {
      total += d.total || 0;
      remember += d.remember || 0;
      fuzzy += d.fuzzy || 0;
      forgot += d.forgot || 0;
    });
    const days = Object.keys(state.reviewLog).filter(d => (state.reviewLog[d].total || 0) > 0).sort();
    // 连续回顾天数（从今天或昨天往前数）
    let streak = 0;
    let cur = days.length ? days[days.length - 1] : null;
    if (cur) {
      const anchor = (cur === todayStr() || cur === addDays(todayStr(), -1)) ? cur : null;
      if (anchor) {
        cur = anchor;
        while (state.reviewLog[cur] && (state.reviewLog[cur].total || 0) > 0) {
          streak++;
          cur = addDays(cur, -1);
        }
      }
    }
    return { total, remember, fuzzy, forgot, days: days.length, streak, poolSize: state.reviewPool.length };
  }

  /* ---------- Derived: Period prediction ---------- */
  function periodPrediction() {
    const recs = state.periodRecords.slice().sort((a, b) => (a.start || "").localeCompare(b.start || ""));
    const cfg = state.periodConfig;
    let cycleLen = cfg.cycleLen, periodLen = cfg.periodLen;
    if (recs.length >= 2) {
      const starts = recs.map(r => r.start);
      const gaps = [];
      for (let i = 1; i < starts.length; i++) {
        const g = dayDiff(starts[i - 1], starts[i]);
        if (g >= 15 && g <= 60) gaps.push(g);
      }
      if (gaps.length) {
        const avg = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
        cycleLen = avg;
      }
    }
    const last = recs.length ? recs[recs.length - 1] : null;
    const nextStart = last ? addDays(last.start, cycleLen) : null;
    const daysUntil = nextStart ? dayDiff(todayStr(), nextStart) : null;
    const ovStart = nextStart ? addDays(nextStart, -14) : null;
    const ovEnd = nextStart ? addDays(nextStart, -10) : null;
    const fertileStart = nextStart ? addDays(nextStart, -20) : null;
    const fertileEnd = nextStart ? addDays(nextStart, -11) : null;
    const cycleDay = last ? dayDiff(last.start, todayStr()) + 1 : null;
    return { cycleLen, periodLen, last, nextStart, daysUntil, ovStart, ovEnd, fertileStart, fertileEnd, cycleDay, recs };
  }

  function gradeLabel(g) { return g === "remember" ? "记住了" : g === "fuzzy" ? "模糊" : g === "forgot" ? "忘了" : ""; }
  function addToReviewPool(sourceType, sourceId, title, content) {
    if (state.reviewPool.some(p => p.sourceType === sourceType && p.sourceId === sourceId)) {
      toast("这条已经在复习池里了"); return;
    }
    state.reviewPool.push({
      id: uid(), sourceType, sourceId, title, content,
      box: 0, due: todayStr(), lastGrade: "", history: [], addedAt: Date.now()
    });
    markChanged(); toast("已加入复习池");
    if (ui.view === "review") render();
  }

  /* ---------- 启发式提问生成：基于内容追问「为什么 / 依据 / 观点推导」 ---------- */
  function quizClean(s) {
    return String(s || "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ")
      .replace(/(解读|分析|判断|点评|观点)\s*[:：]\s*/g, "")
      .replace(/^[「『《"'【\s]+|[」』》"'】\s]+$/g, "").trim();
  }
  function quizClip(s, n) {
    s = quizClean(s);
    return s.length > n ? s.slice(0, n).replace(/[，,、；;：:。.\s]+$/, "") : s;
  }
  // 从内容里挑出最有信息量的一个完整短语（含因果/判断/结论/数字/区别），作为提问的具体锚点
  function quizKeySentence(text) {
    const parts = quizClean(text).split(/[。！？!?；;，,]/).map(x => x.trim()).filter(x => x.length >= 4);
    if (!parts.length) return "";
    const weight = x => {
      let w = Math.min(x.length, 24);
      if (/因为|由于|导致|推动|带动|传导|利好|利空|影响|引发|意味着|反映|信号|背后|所以|因而|机制|逻辑|路径|取决于/.test(x)) w += 38;
      if (/认为|判断|预计|料|看好|警惕|风险|建议|有望|或将|大概率|观点|结论|需关注|值得/.test(x)) w += 32;
      if (/区别|差异|而不用|而不是|分别|适用|语境|规则|用法/.test(x)) w += 26;
      if (/\d/.test(x)) w += 14;
      return w;
    };
    return parts.sort((a, b) => weight(b) - weight(a))[0] || "";
  }
  function makeQuizQuestion(title, content, sourceType) {
    const rawTitle = String(title || "").trim();
    // 标题形如「类别：具体主题」时取冒号前主题，避免过长
    const core = quizClip(rawTitle.replace(/^([^：:]{2,26})[：:]/, "$1"), 26) || quizClip(rawTitle, 26);
    const body = quizClean(content);
    const k = quizKeySentence(body);
    const hasCause = /因为|由于|导致|推动|带动|传导|利好|利空|影响|引发|意味着|反映|信号|背后|所以|因而|机制|逻辑|路径|取决于/.test(body);
    const hasView = /认为|判断|预计|料|看好|警惕|风险|建议|有望|或将|大概率|观点|结论|需关注/.test(body);
    const hasDiff = /区别|差异|对比|而不用|而不是|分别|适用|语境|VS|vs/.test(body + " " + rawTitle);
    const hasRule = /用法|规则|结构|时态|虚拟|助词|冠词|介词|搭配|公式|定义|概念/.test(body + " " + rawTitle);
    const hasData = /\d+(\.\d+)?\s*(%|亿|万|倍|个百分点|bp|元|天)/.test(body);
    // 标题本身就是具体问句就直接保留
    if (/[？?]$/.test(rawTitle) && /(为什么|如何|怎么|哪些|凭什么|依据|区别|为何)/.test(rawTitle)) return rawTitle;
    if (hasDiff) return "「" + core + "」两者的关键区别是什么？各自在什么语境下使用？";
    if (hasRule && sourceType === "auto-insight") {
      return "「" + core + "」这条规则是怎么运作的？" + (k ? "为什么是「" + k + "」？" : "能举一个体现它的例子吗？");
    }
    if (hasCause && k) {
      if (/反映|信号|意味着|表明|说明|印证|预期/.test(k)) {
        return "「" + core + "」中「" + k + "」说明了什么？这一信号背后的原因是什么？";
      }
      return "「" + core + "」为什么会「" + k + "」？背后的传导逻辑是什么？";
    }
    if (hasView && k) {
      return "关于「" + core + "」，为什么会有「" + k + "」这一判断？支撑它的依据是什么？";
    }
    if (hasData && k) {
      return "「" + core + "」中「" + k + "」这组数据反映了什么趋势，原因是什么？";
    }
    if (k) return "「" + core + "」——「" + k + "」这个结论是怎么推导出来的？依据是什么？";
    return "「" + core + "」这个观点是如何得出的？试着说出它的论据。";
  }

  // 每天从 Insight 与每日新闻中自动挑取内容，生成 3–5 条轻量知识点提问加入复习池
  function autoDailyQuiz(force) {
    const today = todayStr();
    if (!force && state.autoQuizDays && state.autoQuizDays[today]) return;
    if (force) {
      // 新闻 feed 更新后，替换当天尚未复习的自动提问（保留已评分的）
      state.reviewPool = state.reviewPool.filter(p =>
        !(p.autoDate === today && (p.autoKey || "").startsWith("auto|") && !(p.history && p.history.length)));
    }
    const todayAuto = state.reviewPool.filter(p => p.autoDate === today && (p.autoKey || "").startsWith("auto|")).length;
    const budget = Math.max(0, 5 - todayAuto);
    if (!budget) { state.autoQuizDays[today] = todayAuto; return; }
    const poolKeys = new Set(state.reviewPool.map(p => (p.sourceType || "") + "|" + (p.sourceId || "")));
    const pick = (arr, type) => arr.filter(x => x && x.title)
      .slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0))
      .map(x => ({ sourceType: type, sourceId: x.id, data: x, fresh: !poolKeys.has(type + "|" + x.id) }))
      .sort((a, b) => (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0));
    const ins = pick(state.insights, "auto-insight");
    const nws = pick(state.news, "auto-news");
    const total = Math.min(budget, ins.length + nws.length);
    if (!total) return;
    // 尽量两类均衡，不足时由另一类补足
    const wantIns = Math.min(ins.length, Math.ceil(total / 2));
    const wantNws = Math.min(nws.length, total - wantIns);
    let chosen = ins.slice(0, wantIns).concat(nws.slice(0, wantNws));
    if (chosen.length < total) {
      const used = new Set(chosen.map(c => c.sourceId));
      ins.concat(nws).forEach(c => { if (chosen.length < total && !used.has(c.sourceId)) { chosen.push(c); used.add(c.sourceId); } });
    }
    const existingKeys = new Set(state.reviewPool.map(p => p.autoKey).filter(Boolean));
    let added = 0;
    chosen.forEach(c => {
      const autoKey = "auto|" + today + "|" + c.sourceType + "|" + c.sourceId;
      if (existingKeys.has(autoKey)) return;
      const d = c.data;
      const originTitle = String(d.title).trim();
      const content = c.sourceType === "auto-news"
        ? ((d.summary || "") + (d.analysis ? (d.summary ? "\n" : "") + "解读：" + d.analysis : "")).trim()
        : (d.content || "").trim();
      const question = makeQuizQuestion(originTitle, content, c.sourceType);
      state.reviewPool.push({
        id: uid(), sourceType: c.sourceType, sourceId: c.sourceId, autoKey, autoDate: today,
        title: question, content, originTitle, box: 0, due: today, lastGrade: "", history: [], addedAt: Date.now()
      });
      existingKeys.add(autoKey);
      added++;
    });
    state.autoQuizDays[today] = todayAuto + added;
    if (added) { markChanged(); polishAutoQuestionsWithAI(); }
  }
  function sourceLabel(item) {
    if (item.sourceType === "auto-insight") return "每日提问 · Insight";
    if (item.sourceType === "auto-news") return "每日提问 · 新闻";
    if (item.sourceType === "news") return "每日新闻";
    if (item.sourceType === "insight") return "Insight 见解";
    return "手动加入";
  }

  /* ---------- Toast & Modal ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
  }
  function openModal(title, bodyHtml, footerHtml) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = bodyHtml;
    document.getElementById("modalFooter").innerHTML = footerHtml || "";
    document.getElementById("modalBackdrop").hidden = false;
    const first = document.querySelector("#modalBody input, #modalBody textarea, #modalBody select");
    if (first) setTimeout(() => first.focus(), 30);
  }
  function closeModal() { document.getElementById("modalBackdrop").hidden = true; }

  /* ---------- Reminders（重要日子 / 心情 / 睡眠） ---------- */
  let remindQueue = [];
  function showRemindBanner(title, body) {
    let el = document.getElementById("remindBanner");
    if (!el) {
      el = document.createElement("div");
      el.id = "remindBanner";
      el.className = "remind-banner";
      document.body.appendChild(el);
    }
    remindQueue.push({ title, body });
    el.innerHTML = '<div class="remind-banner-head"><span>🔔 温馨提醒</span>' +
      '<button class="icon-btn" data-action="dismiss-remind" title="关闭提醒">✕</button></div>' +
      remindQueue.map(r => '<div class="remind-banner-item"><b>' + esc(r.title) + '</b><div>' + esc(r.body) + '</div></div>').join("");
    el.hidden = false;
  }
  function pushReminder(title, body) {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try { new Notification(title, { body }); } catch (e) { /* 部分环境不支持构造 */ }
    }
    showRemindBanner(title, body);
  }
  function reminderKeyed(key, title, body) {
    const today = todayStr();
    state.remindLog = state.remindLog || {};
    const log = state.remindLog[today] = state.remindLog[today] || {};
    if (log[key]) return;
    log[key] = 1;
    markChanged();
    pushReminder(title, body);
  }
  function checkReminders(firstOpen) {
    if (!state.remindEnabled) return;
    const today = todayStr();
    const hour = new Date().getHours();
    // 重要日子（自定义 + 默认节日）：当天上午 8 点、倒计时 1 天、3 天
    const list = state.milestones.map(m => ({ m, days: dayDiff(today, m.date) }))
      .concat(builtinFestivals().map(f => ({ m: f, days: f.days })));
    list.forEach(({ m, days }) => {
      if (days === 0 && hour >= 8) reminderKeyed("day0:" + m.id, "今天是「" + m.title + "」", "这个特别的日子到啦，别忘了好好庆祝一下 ✨");
      else if (days === 1) reminderKeyed("day1:" + m.id, "「" + m.title + "」明天就到啦", "距离「" + m.title + "」只剩 1 天，可以提前准备一下");
      else if (days === 3) reminderKeyed("day3:" + m.id, "「" + m.title + "」还有 3 天", "距离「" + m.title + "」还有 3 天，记得留意");
    });
    // 当天早上 6 点以后第一次打开 APP：提醒记录昨晚睡眠
    // 6 点前打开不消费「当天首次打开」资格，也不提示；等 6~12 点首次打开才提醒
    if (hour >= 6 && hour < 12 && state.remindOpenedDate !== today) {
      state.remindOpenedDate = today;
      markChanged();
      const hasSleep = state.journalLogs.some(l => l.date === today && l.sleepHours);
      if (firstOpen && !hasSleep) {
        reminderKeyed("sleep", "记录昨晚的睡眠吧", "早上好，花几秒记一下昨晚睡了多久、睡得怎么样～");
      }
    }
    // 每天晚上 10 点：提醒记录心情
    if (hour >= 22) {
      const hasMood = state.journalLogs.some(l => l.date === today && l.mood);
      if (!hasMood) reminderKeyed("mood", "记录今天的心情吧", "夜深了，给今天的心情留一句话，慢慢沉淀 ✿");
    }
  }
  function askNotifyPermission() {
    if (typeof Notification === "undefined") { toast("当前浏览器不支持系统通知，将使用应用内提醒"); return; }
    Notification.requestPermission().then(p => {
      toast(p === "granted" ? "已开启系统通知提醒" : "未授权系统通知，将使用应用内提醒");
    });
  }

  /* ---------- Rendering ---------- */
  function setHeader(title, subtitle) {
    document.getElementById("pageTitle").textContent = title;
    document.getElementById("pageSubtitle").textContent = subtitle || "";
  }
  const VIEW_META = {
    overview: ["工作总览", "一眼看见坚持与积累"],
    todos: ["待办清单", "把要做的事和重要事项都放在这里"],
    habits: ["每日打卡", "每天一点，积累看得见"],
    journal: ["身心手记", "记录身体、心情与重要的日子"],
    news: ["每日新闻", "经济 · 金融 · 商业 · 前沿科技，带来源与解读"],
    insights: ["Insight 知识库", "把每天学到的一点见解，慢慢攒成自己的文库"],
    review: ["复习回顾", "按遗忘曲线轻度复习，让知识真正留下来"],
    inspiration: ["灵感收集", "先存下想看的书、课程、播客与长文"],
    retro: ["成长复盘", "每周、每月回看，看见自己的变化"],
    settings: ["设置与同步", "让手机和电脑共享同一份历史数据"]
  };
  const VIEW_LIST = [
    ["overview", "总览", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>'],
    ["todos", "待办", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>'],
    ["habits", "打卡", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 15l2 2 4-4"/></svg>'],
    ["journal", "身心手记", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'],
    ["news", "每日新闻", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9h4"/><path d="M10 6h8M10 10h8M10 14h4"/></svg>'],
    ["insights", "Insight", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/></svg>'],
    ["review", "复习回顾", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>'],
    ["inspiration", "灵感收集", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'],
    ["retro", "成长复盘", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>'],
    ["settings", "设置与同步", '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>']
  ];

  function updateNav() {
    document.querySelectorAll("[data-view]").forEach(el => {
      el.classList.toggle("active", el.dataset.view === ui.view);
    });
    const due = dueReviewCount();
    document.querySelectorAll('[data-view="review"] .nav-badge').forEach(b => b.remove());
    if (due > 0) {
      const navReview = document.querySelector('.sidebar .nav-item[data-view="review"]');
      if (navReview) {
        const badge = document.createElement("span");
        badge.className = "nav-badge";
        badge.textContent = due;
        navReview.appendChild(badge);
      }
    }
  }
  function render() {
    autoDailyQuiz();
    updateNav();
    const el = document.getElementById("content");
    const m = VIEW_META[ui.view] || VIEW_META.todos;
    setHeader(m[0], m[1]);
    if (ui.view === "overview") { renderOverview(el); }
    else if (ui.view === "todos") { renderTodos(el); }
    else if (ui.view === "habits") { renderHabits(el); }
    else if (ui.view === "journal") { renderJournal(el); }
    else if (ui.view === "news") { renderNews(el); }
    else if (ui.view === "insights") { renderInsights(el); }
    else if (ui.view === "review") { renderReview(el); }
    else if (ui.view === "inspiration") { renderInspiration(el); }
    else if (ui.view === "retro") { renderRetro(el); }
    else if (ui.view === "settings") { renderSettings(el); }
  }
  function switchView(view) {
    ui.view = view;
    closeMore();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function openMore() {
    const grid = document.getElementById("moreGrid");
    grid.innerHTML = VIEW_LIST.map(([v, label, svg]) =>
      '<button class="more-tile ' + (ui.view === v ? "active" : "") + '" data-view="' + v + '">' + svg + '<span>' + label + '</span></button>'
    ).join("");
    document.getElementById("moreBackdrop").hidden = false;
  }
  function closeMore() { document.getElementById("moreBackdrop").hidden = true; }

  /* ---------- View: Todos ---------- */
  function renderTodos(el) {
    setHeader("待办清单", "按日历安排每一天，按优先级先把最重要的事做完");
    const openCount = state.todos.filter(t => !t.done).length;
    const missedCount = state.todos.filter(todoMissed).length;
    const p0Count = state.todos.filter(t => todoPriority(t) === "P0" && !t.done).length;
    const p1Count = state.todos.filter(t => todoPriority(t) === "P1" && !t.done).length;

    el.innerHTML =
      '<div class="toolbar">' +
        '<span class="badge badge-accent">待完成 ' + openCount + '</span>' +
        '<span class="badge badge-missed">未完成 ' + missedCount + '</span>' +
        (p0Count ? '<span class="badge badge-p0">P0 ' + p0Count + '</span>' : '') +
        (p1Count ? '<span class="badge badge-p1">P1 ' + p1Count + '</span>' : '') +
        '<div class="spacer"></div>' +
        '<button class="btn btn-sm btn-primary" data-action="cal-add" data-date="' + ui.calSelected + '">+ 新建待办</button>' +
      '</div>' + renderTodoCalendar();
  }

  function todoRingSvg(prog, done) {
    if (!prog.multi) return "";
    const r = 13, c = 2 * Math.PI * r;
    const pct = done ? 100 : prog.pct;
    const off = c * (1 - pct / 100);
    const color = done ? "var(--success)" : (prog.passed >= prog.span ? "var(--danger)" : "var(--accent)");
    return '<span class="todo-ring" title="第 ' + prog.passed + ' / ' + prog.span + ' 天">' +
      '<svg viewBox="0 0 34 34" width="34" height="34">' +
        '<circle cx="17" cy="17" r="' + r + '" fill="none" stroke="var(--surface-hover)" stroke-width="3.2"/>' +
        '<circle cx="17" cy="17" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + off + '" transform="rotate(-90 17 17)"/>' +
        '<text x="17" y="20" text-anchor="middle" font-size="9.5" font-weight="700" fill="' + color + '">' + prog.passed + '/' + prog.span + '</text>' +
      '</svg></span>';
  }
  // 某一天的重要日子（自定义重要日子 + 默认节日），供待办日历视图标记
  function dayMilestones(ds) {
    const out = [];
    (state.milestones || []).forEach(ms => {
      if (ms.date === ds) out.push({ title: ms.title, color: ms.accent || "#c05d6b", isFestival: false });
    });
    const yr = Number(String(ds).slice(0, 4));
    FESTIVALS.forEach(f => {
      if ((state.hiddenFestivals || []).includes(f.key)) return;
      if (festivalDate(f, yr) === ds) out.push({ title: f.name, color: f.color, isFestival: true });
    });
    return out;
  }

  function renderTodoCalendar() {
    const y = ui.calYear, m = ui.calMonth;
    const first = new Date(y, m, 1);
    const startOffset = (first.getDay() + 6) % 7; // 周一为一周起点
    const start = new Date(y, m, 1 - startOffset);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      cells.push(d);
    }
    const monthNames = ["1 月", "2 月", "3 月", "4 月", "5 月", "6 月", "7 月", "8 月", "9 月", "10 月", "11 月", "12 月"];

    let h = '<div class="card calendar-card">';
    h += '<div class="cal-head"><div class="cal-month">' + y + ' 年 ' + monthNames[m] + '</div>' +
      '<div class="cal-nav">' +
        '<button class="btn btn-sm" data-action="cal-prev">‹ 上月</button>' +
        '<button class="btn btn-sm" data-action="cal-today">今天</button>' +
        '<button class="btn btn-sm" data-action="cal-next">下月 ›</button>' +
      '</div></div>';
    h += '<div class="cal-weekdays">' + ["一", "二", "三", "四", "五", "六", "日"].map(w => "<div>" + w + "</div>").join("") + '</div>';
    h += '<div class="cal-grid">';
    cells.forEach(d => {
      const ds = toDateStr(d);
      const items = todosOn(ds);
      const other = d.getMonth() !== m;
      const cls = ["cal-cell", other ? "other-month" : "", ds === todayStr() ? "today" : "", ds === ui.calSelected ? "selected" : ""].join(" ");
      let dots = "";
      items.slice(0, 6).forEach(t => {
        const p = todoPriority(t);
        dots += '<span class="cal-dot ' + (t.done ? "done" : "prio-" + p.toLowerCase()) + '" title="' + p + '"></span>';
      });
      const preview = items.length ? esc(items[0].title) : "";
      const ms = dayMilestones(ds);
      const msTag = ms.length
        ? '<div class="cal-milestone" style="background:' + hexToRgba(ms[0].color, .14) + ';color:' + esc(ms[0].color) + '" title="' + esc(ms.map(x => x.title).join("、")) + '">' +
            '<span class="cal-ms-ico">' + (ms[0].isFestival ? "✦" : "★") + '</span>' + esc(ms[0].title) + '</div>'
        : "";
      h += '<button class="' + cls + (ms.length ? " has-milestone" : "") + '" data-action="cal-select" data-date="' + ds + '">' +
        '<div class="cal-daynum"><span>' + d.getDate() + '</span>' + (items.length ? '<span class="badge badge-accent">' + items.length + '</span>' : '') + '</div>' +
        msTag +
        '<div class="cal-dots">' + dots + '</div>' +
        (preview ? '<div class="cal-preview">' + preview + '</div>' : '') +
        '</button>';
    });
    h += '</div>';

    // 选中日期面板（当日待办，按优先级由高到低排序）
    const sel = ui.calSelected;
    const selItems = todosOn(sel);
    const dayLabel = { "0": "今天", "-1": "昨天", "1": "明天" }[String(dayDiff(todayStr(), sel))];
    h += '<div class="cal-day-panel" id="calDayPanel"><div class="cal-day-panel-head">' +
      '<div class="cal-day-panel-title">当日待办 · ' + esc(sel) + ' ' + esc(weekdayCN(sel)) + (dayLabel ? ' <span class="badge badge-accent">' + dayLabel + '</span>' : '') + '</div>' +
      '<button class="btn btn-sm btn-primary" data-action="cal-add" data-date="' + sel + '">+ 添加当天待办</button>' +
      '</div>';
    const selMs = dayMilestones(sel);
    if (selMs.length) {
      const diffDays = dayDiff(todayStr(), sel);
      const countdown = diffDays === 0 ? "就是今天" : (diffDays > 0 ? "还有 " + diffDays + " 天" : "已过 " + Math.abs(diffDays) + " 天");
      h += '<div class="cal-ms-banner">' + selMs.map(x =>
        '<span class="cal-ms-chip" style="background:' + hexToRgba(x.color, .14) + ';color:' + esc(x.color) + '">' +
        (x.isFestival ? "✦" : "★") + ' ' + esc(x.title) + '</span>').join("") +
        '<span class="cal-ms-count">' + countdown + '</span></div>';
    }
    if (!selItems.length) {
      h += '<div style="font-size:12.5px;color:var(--text-muted);padding:8px 2px;">这一天还没有安排</div>';
    } else {
      h += '<div class="todo-list todo-grid">';
      selItems.forEach(t => {
        const prog = todoProgress(t, sel);
        const missed = todoMissedOn(t, sel);
        const meta = (prog.multi
          ? esc(todoStart(t).slice(5)) + ' 起 · 截止 ' + esc(todoEnd(t).slice(5)) + ' · 共 ' + prog.span + ' 天'
          : (t.date ? '截止 ' + esc(t.date) : '未排期')) + (missed ? ' · 未完成' : '');
        const p = todoPriority(t);
        h += '<div class="todo-row ' + (t.done ? "done" : "") + (missed ? " is-missed" : "") + '">' +
          '<button class="checkbox ' + (t.done ? "checked" : "") + '" data-action="toggle-todo" data-id="' + t.id + '">' + (t.done ? checkSvg() : "") + '</button>' +
          '<div class="todo-body">' +
            '<div class="todo-title" data-action="edit-todo" data-id="' + t.id + '">' + esc(t.title) + (missed ? '<span class="todo-missed-tag">未完成</span>' : '') + '</div>' +
            '<span class="todo-meta ' + (missed ? "overdue" : "") + '">' + meta + '</span>' +
          '</div>' +
          todoRingSvg(prog, t.done) +
          '<button class="prio-badge prio-' + p + '" data-action="cycle-priority" data-id="' + t.id + '" title="当前 ' + p + '（' + PRIORITY_META[p].label + '），点击切换优先级">' + p + '</button>' +
          '<span class="row-actions"><button class="icon-btn danger" data-action="delete-todo" data-id="' + t.id + '">' + trashSvg() + '</button></span>' +
        '</div>';
      });
      h += '</div>';
    }
    h += '</div></div>';
    return h;
  }
  // 点击日历日期后，平滑滚动到日历下方的「当日待办」面板
  function scrollToDayPanel() {
    requestAnimationFrame(() => {
      const panel = document.getElementById("calDayPanel");
      if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  /* ---------- View: Habits ---------- */
  function habitGroups() {
    const seen = [];
    state.habits.forEach(hb => { const g = hb.group || "学习"; if (!seen.includes(g)) seen.push(g); });
    return seen.sort((a, b) => {
      const ia = HABIT_GROUPS.indexOf(a), ib = HABIT_GROUPS.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return 0;
    });
  }
  // 打卡一/二级标题图标（统一线框风格，互相不同）
  const HABIT_ICONS = {
    book:       '<path d="M2 4.5A2.5 2.5 0 0 1 4.5 2H11v18H4.5A2.5 2.5 0 0 0 2 22z"/><path d="M22 4.5A2.5 2.5 0 0 0 19.5 2H13v18h6.5a2.5 2.5 0 0 1 2.5 2z"/>',
    dumbbell:   '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    globe:      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
    message:    '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8A8.5 8.5 0 0 1 12 20a8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5z"/>',
    lotus:      '<path d="M12 21c-4 0-7-2.5-7-6 0-2 1.5-3.5 3-4-1-2 .5-5 4-7 3.5 2 5 5 4 7 1.5.5 3 2 3 4 0 3.5-3 6-7 6z"/><path d="M12 21V7"/>',
    stretch:    '<circle cx="12" cy="4.5" r="2"/><path d="M12 7v6M6 9l6 2 6-2M9 21l3-8 3 8"/>',
    music:      '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    headphones: '<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="2" y="14" width="4" height="6" rx="2"/><rect x="18" y="14" width="4" height="6" rx="2"/>',
    mic:        '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/>',
    pen:        '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    tag:        '<path d="M20.6 13.4 12 22l-9-9V4h9l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
    flame:      '<path d="M12 22c4 0 7-2.8 7-6.5 0-2.5-1.5-4.5-3-6-.2 2-1.3 3.2-2.5 3.5.5-3-1-6.5-3.5-9 0 3-2 5-3 7.5-.6 1.5-1 2.8-1 4.5C6 19.2 8 22 12 22z"/>',
    run:        '<circle cx="15" cy="4" r="2"/><path d="M11 8l3 2 2-2M14 10l-3 4 3 3-2 5M14 10l4 2 2 4"/>',
    wave:       '<path d="M2 12c2-3 4-3 6 0s4 3 6 0 4-3 6 0"/><path d="M2 17c2-3 4-3 6 0s4 3 6 0 4-3 6 0"/>',
    bike:       '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h3l-2.5 11.5M5.5 17.5l5-9h4l4 9M10.5 8.5h4"/>',
    ball:       '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18M3 12h18M5.5 5.5c4 3 9 3 13 0M5.5 18.5c4-3 9-3 13 0"/>',
    star:       '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
    heart:      '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
    leaf:       '<path d="M11 20A7 7 0 0 1 4 13c0-5 5-9 16-9 0 11-4 16-9 16z"/><path d="M4 20c3-4 6-7 11-10"/>',
    sun:        '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon:       '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    flag:       '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>'
  };
  function habitIconSvg(key, cls) {
    return '<span class="' + cls + '"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (HABIT_ICONS[key] || HABIT_ICONS.star) + '</svg></span>';
  }
  // 一级大类图标：学习→书本，运动→哑铃，其余按名称哈希分配
  const GROUP_ICON_KEYS = ["book", "dumbbell", "heart", "leaf", "sun", "flag"];
  function habitGroupIcon(group) {
    if (group === "学习") return habitIconSvg("book", "habit-group-ico");
    if (group === "运动") return habitIconSvg("dumbbell", "habit-group-ico");
    let hash = 0;
    for (let i = 0; i < String(group).length; i++) hash = (hash * 31 + String(group).charCodeAt(i)) >>> 0;
    return habitIconSvg(GROUP_ICON_KEYS[hash % GROUP_ICON_KEYS.length], "habit-group-ico");
  }
  // 二级项目图标：按关键词匹配专属图标，兜底按名称哈希从图标池取，并避开已用图标保证互不相同
  const HABIT_ICON_RULES = [
    [/英语|英文|日语|法|西语|德|语言|托福|雅思|GRE/, "globe"],
    [/韩语|韩文/, "message"],
    [/瑜伽|冥想|禅|静心/, "lotus"],
    [/普拉提|拉伸|柔韧|形体/, "stretch"],
    [/舞|爵士|街舞|芭蕾|国标/, "music"],
    [/听力|听/, "headphones"],
    [/口语|说|发音|演讲|朗读/, "mic"],
    [/写作|作文|日记|笔记|手账|书法/, "pen"],
    [/单词|词汇|背词|词库/, "tag"],
    [/语法|阅读|读书|书|文学|课程|网课/, "book"],
    [/跑步|慢跑|散步|走步|徒步/, "run"],
    [/游泳|潜水/, "wave"],
    [/骑行|单车|自行车/, "bike"],
    [/健身|力量|举铁|哑铃|撸铁|核心/, "dumbbell"],
    [/球|篮球|羽毛球|网球|乒乓|足球|排球/, "ball"],
    [/音乐|唱歌|钢琴|吉他|小提琴|乐/, "music"],
    [/英语|学习/, "book"]
  ];
  const HABIT_ICON_POOL = ["star", "heart", "leaf", "sun", "moon", "flag", "flame", "globe", "book", "music", "tag", "dumbbell", "lotus", "wave", "ball", "pen"];
  function habitItemIcon(name, used) {
    const key = (rule => rule ? rule[1] : null)(HABIT_ICON_RULES.find(r => r[0].test(name)));
    if (key && !used.has(key)) { used.add(key); return habitIconSvg(key, "habit-ico"); }
    let hash = 0;
    for (let i = 0; i < String(name).length; i++) hash = (hash * 31 + String(name).charCodeAt(i)) >>> 0;
    const start = key ? HABIT_ICON_POOL.indexOf(key) : (hash % HABIT_ICON_POOL.length);
    for (let i = 0; i < HABIT_ICON_POOL.length; i++) {
      const k = HABIT_ICON_POOL[(start + i) % HABIT_ICON_POOL.length];
      if (!used.has(k)) { used.add(k); return habitIconSvg(k, "habit-ico"); }
    }
    return habitIconSvg(key || "star", "habit-ico");
  }

  function renderHabits(el) {
    setHeader("每日打卡", "每天一点，积累看得见");
    const today = todayStr();
    const checkedToday = state.habits.filter(h => (state.checkins[h.id] || {})[today]).length;
    const bestStreak = state.habits.reduce((m, h) => Math.max(m, streakOf(h.id)), 0);
    const totalAll = state.habits.reduce((s, h) => s + totalOf(h.id), 0);

    let h = '<div class="habit-summary">' +
      '<div class="card stat-card accent"><div class="stat-label">今日已打卡</div><div class="stat-value">' + checkedToday + '<small>/ ' + state.habits.length + '</small></div></div>' +
      '<div class="card stat-card success"><div class="stat-label">当前最长连续</div><div class="stat-value">' + bestStreak + '<small>天</small></div></div>' +
      '<div class="card stat-card"><div class="stat-label">学习 · 累计时长</div><div class="stat-value stat-time">' + fmtMinutes(groupMinutes("学习")) + '</div><div class="stat-trend">累计 ' + state.habits.filter(x => (x.group || "学习") === "学习").reduce((s, x) => s + totalOf(x.id), 0) + ' 次</div></div>' +
      '<div class="card stat-card"><div class="stat-label">运动 · 累计时长</div><div class="stat-value stat-time">' + fmtMinutes(groupMinutes("运动")) + '</div><div class="stat-trend">累计 ' + state.habits.filter(x => (x.group || "学习") === "运动").reduce((s, x) => s + totalOf(x.id), 0) + ' 次</div></div>' +
      '</div>';

    h += '<div class="section-head"><div class="section-title">我的打卡项目</div>' +
      '<button class="btn btn-sm btn-primary" data-action="add-habit">+ 新增项目</button></div>';

    if (!state.habits.length) {
      return el.innerHTML = h + '<div class="card empty-state"><div class="empty-icon">◎</div><p>还没有打卡项目，点右上角新增一个吧</p></div>';
    }

    const usedIcons = new Set();
    habitGroups().forEach(group => {
      const items = state.habits.filter(hb => (hb.group || "学习") === group);
      if (!items.length) return;
      h += '<div class="habit-group-head"><span class="habit-group-title">' + habitGroupIcon(group) + esc(group) + '</span>' +
        '<span class="habit-group-count">' + items.length + ' 项 · 累计 ' + fmtMinutes(groupMinutes(group)) + '</span>' +
        '<button class="btn btn-xs" data-action="add-habit" data-group="' + esc(group) + '">+ 添加</button></div>';
      h += '<div class="habit-grid">';
      items.forEach(habit => {
        const rec = (state.checkins[habit.id] || {})[today];
        const done = !!rec;
        const duration = typeof rec === "string" ? rec : "";
        const streak = streakOf(habit.id);
        const total = totalOf(habit.id);
        const mins = minutesOf(habit.id);
        const picking = !!ui.pickingDuration[habit.id];
        const heatOpen = !!ui.openHeatmap[habit.id];
        const flash = ui.flashHabit === habit.id;
        h += '<div class="card habit-card' + (flash ? " just-checked" : "") + (done ? " is-done" : "") + (picking ? " is-picking" : "") + '" style="--habit-color:' + esc(habit.color) + ';--habit-soft:' + hexToRgba(habit.color, .14) + ';--habit-deep:' + lerpHex(habit.color, "#2b2638", .3) + '">' +
          '<div class="habit-top">' +
            habitItemIcon(habit.name, usedIcons) +
            '<span class="habit-name">' + esc(habit.name) + '</span>' +
            '<button class="icon-btn" data-action="edit-habit" data-id="' + habit.id + '" title="编辑项目">' + editSvg() + '</button>' +
            '<button class="icon-btn danger" data-action="delete-habit" data-id="' + habit.id + '" title="删除">' + trashSvg() + '</button>' +
          '</div>' +
          '<div class="habit-stats">' +
            '<div class="habit-streak">连续 <strong class="streak-num">' + streak + '</strong> 天</div>' +
            '<div class="habit-substats"><span>累计 <b class="sub-num">' + total + '</b> 天</span><span>·</span><span>时长 ' + hlNums(fmtMinutes(mins)) + '</span></div>' +
          '</div>' +
          '<div class="habit-action-row">' +
            '<button class="habit-main-btn ' + (done ? "done" : "") + '" data-action="habit-quick-check" data-id="' + habit.id + '">' +
              (done ? checkSvg() + ' 今日已打卡' : '+ 今日打卡') +
            '</button>' +
            (done
              ? '<button class="habit-dur-tag" data-action="pick-duration" data-id="' + habit.id + '" title="点击修改时长">' + (duration ? esc(duration) : '选时长') + '</button>'
              : '') +
            (picking ? '<div class="duration-popover">' +
              '<div class="duration-popover-title">选择今日打卡时长</div>' +
              '<div class="duration-row">' +
                DURATION_OPTIONS.map(opt =>
                  '<button class="duration-btn ' + (duration === opt ? "active" : "") + '" data-action="checkin-duration" data-id="' + habit.id + '" data-duration="' + esc(opt) + '">' + esc(opt) + '</button>'
                ).join("") +
              '</div>' +
              (done ? '<button class="duration-clear" data-action="clear-checkin" data-id="' + habit.id + '" title="取消今日打卡">取消今日打卡</button>' : '') +
            '</div>' : '') +
          '</div>' +
          '<div class="heatmap-trigger">' +
            '<button class="heatmap-toggle" data-action="toggle-heatmap" data-id="' + habit.id + '">' +
              '<span class="caret">' + (heatOpen ? "▾" : "▸") + '</span> 近 3 周打卡记录' +
            '</button>' +
          '</div>' +
          (heatOpen ? '<div class="heatmap-block">' +
            '<div class="heat-weeks">' + buildHeatmap(habit.id, habit.color) + '</div>' +
            '<div class="heatmap-legend"><span>每格为一周 · 小点代表周一至周日</span></div>' +
          '</div>' : '') +
        '</div>';
      });
      h += '</div>';
    });
    el.innerHTML = h;
    if (ui.flashHabit) {
      setTimeout(() => {
        ui.flashHabit = null;
        document.querySelectorAll(".habit-card.just-checked").forEach(c => c.classList.remove("just-checked"));
      }, 700);
    }
  }

  function buildHeatmap(habitId, color) {
    const map = state.checkins[habitId] || {};
    const today = todayStr();
    // 本周周日为终点，向前 3 周；每周一块，3 列排布（每行 3 条）
    const d = parseDate(today);
    const toSunday = 6 - d.getDay();
    const end = addDays(today, toSunday);
    const start = addDays(end, -(3 * 7 - 1));
    let blocks = "";
    for (let w = 0; w < 3; w++) {
      const wkStart = addDays(start, w * 7);
      const wkEnd = addDays(wkStart, 6);
      let cnt = 0, dots = "";
      for (let day = 0; day < 7; day++) {
        const ds = addDays(wkStart, day);
        const future = ds > today;
        const rec = map[ds];
        const on = !!rec;
        if (on) cnt++;
        const dur = typeof rec === "string" ? " · " + rec : "";
        dots += '<span class="heat-dot' + (on ? " on" : "") + '" style="' + (on ? "background:" + esc(color) : "") + '" title="' + ds + (on ? " 已打卡" + dur : " 未打卡") + '"' + (future ? ' opacity="0.3"' : "") + '></span>';
      }
      const ratio = cnt / 7;
      const bg = cnt ? hexToRgba(color, 0.10 + ratio * 0.55) : "#f1f0ec";
      const border = cnt ? hexToRgba(color, 0.22 + ratio * 0.35) : "var(--border)";
      const numColor = cnt ? esc(color) : "var(--text-muted)";
      const range = wkStart.slice(5).replace("-", "/") + "–" + wkEnd.slice(5).replace("-", "/");
      blocks += '<div class="heat-week" style="background:' + bg + ';border-color:' + border + '" title="' + range + ' · 打卡 ' + cnt + '/7 天">' +
        '<div class="heat-week-num" style="color:' + numColor + '">' + cnt + '<small>/7</small></div>' +
        '<div class="heat-week-range">' + range + '</div>' +
        '<div class="heat-week-dots">' + dots + '</div>' +
      '</div>';
    }
    return blocks;
  }

  function sourceHtml(source) {
    if (!source) return "";
    const s = String(source).trim();
    if (/^https?:\/\//i.test(s)) {
      return '<div class="insight-entry-source">' + linkSvg() +
        '<a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(s) + '</a></div>';
    }
    return '<div class="insight-entry-source">' + linkSvg() + '<span>出处：' + esc(s) + '</span></div>';
  }

  /* ---------- View: Insights ---------- */
  const INSIGHT_CAT_COLORS = ["#8b6fd1", "#e8a33d", "#4fb3a0", "#5c9fe0", "#df7ca0", "#84bd63", "#b983d9", "#e0835f"];
  function insightCatColor(catId) {
    const idx = state.insightCategories.findIndex(c => c.id === catId);
    return INSIGHT_CAT_COLORS[(idx < 0 ? 0 : idx) % INSIGHT_CAT_COLORS.length];
  }
  function insightCatIcon(name) {
    const n = String(name || "");
    const s = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">';
    if (/韩语|英语|日语|语言|语法|表达|单词|词汇|听说|阅读/.test(n)) return s + '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
    if (/经济|新闻|财经|商业|金融|市场|宏观/.test(n)) return s + '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>';
    if (/工作|职场|项目|会议|管理|效率/.test(n)) return s + '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>';
    return s + '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
  }
  function renderInsights(el) {
    setHeader("Insight 知识库", "把每天学到的一点见解，慢慢攒成自己的文库");
    const activeName = ui.activeCat === "all" ? "全部见解" : (catById(ui.activeCat) || {}).name || "全部见解";
    const total = state.insights.length;
    const catCount = state.insightCategories.length;
    const lastDate = state.insights.map(i => i.date || "").filter(Boolean).sort().pop() || "";

    // 顶部知识库概览条
    let h = '<div class="insight-hero">' +
      '<div class="insight-hero-deco"></div>' +
      '<div class="insight-hero-main">' +
        '<div class="insight-hero-kicker">✦ 知识积累</div>' +
        '<div class="insight-hero-title">一点一滴，攒成自己的见解库</div>' +
        '<div class="insight-hero-sub">' + (total ? '已收藏 ' + total + ' 条见解 · 让每次学习都留下痕迹' : '从记下第一条见解开始，慢慢搭建你的文库') + '</div>' +
      '</div>' +
      '<div class="insight-hero-stats">' +
        '<div class="ihero-stat"><b>' + total + '</b><span>条见解</span></div>' +
        '<div class="ihero-stat"><b>' + catCount + '</b><span>个类别</span></div>' +
        '<div class="ihero-stat ihero-date"><b>' + (lastDate ? lastDate.slice(5).replace("-", "/") : "—") + '</b><span>最近记录</span></div>' +
      '</div>' +
      '<button class="btn btn-primary btn-sm insight-hero-add" data-action="add-insight">+ 记一条</button>' +
    '</div>';

    // 类别 tab：上移为顶部一行
    h += '<div class="insight-cats-bar">';
    h += '<div class="cat-tab ' + (ui.activeCat === "all" ? "active" : "") + '" data-action="cat-select" data-id="all" style="--cat-color:#8b6fd1">' +
      '<span class="cat-ico">' + insightCatIcon("全部") + '</span>' +
      '<span class="cat-name">全部见解</span><span class="cat-count">' + total + '</span></div>';
    state.insightCategories.forEach(c => {
      const cnt = state.insights.filter(i => i.categoryId === c.id).length;
      const color = insightCatColor(c.id);
      h += '<div class="cat-tab ' + (ui.activeCat === c.id ? "active" : "") + '" data-action="cat-select" data-id="' + c.id + '" style="--cat-color:' + color + '">' +
        '<span class="cat-ico">' + insightCatIcon(c.name) + '</span>' +
        '<span class="cat-name">' + esc(c.name) + '</span><span class="cat-count">' + cnt + '</span>' +
        '<span class="cat-actions">' +
          '<button class="icon-btn" data-action="cat-rename" data-id="' + c.id + '" title="重命名类别">' + editSvg(true) + '</button>' +
          '<button class="icon-btn danger" data-action="cat-delete" data-id="' + c.id + '" title="删除类别">' + trashSvg(true) + '</button>' +
        '</span>' +
      '</div>';
    });
    h += '<button class="cat-add-tab" data-action="cat-add">+ 新增类别</button>';
    h += '</div>';

    // 主区域
    h += '<div class="insight-main">';
    h += '<div class="insight-toolbar">' +
      '<div class="section-title">' + esc(activeName) + '<span class="insight-count-pill">' + (ui.activeCat === "all" ? total : state.insights.filter(i => i.categoryId === ui.activeCat).length) + '</span></div>' +
      '<div class="spacer"></div>' +
      '<div class="insight-search">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>' +
        '<input class="input" id="insightSearch" placeholder="搜索见解…" value="' + esc(ui.insightSearch) + '" />' +
      '</div>' +
      '<button class="btn btn-sm btn-primary" data-action="add-insight">+ 记一条</button>' +
      '</div>';

    // 二级聚类筛选条：当前类别下的所有聚类 + 全部
    const catScoped = state.insights.filter(i => ui.activeCat === "all" || i.categoryId === ui.activeCat);
    const clusterCounts = new Map();
    catScoped.forEach(i => {
      const cl = (i.cluster || "").trim();
      if (cl) clusterCounts.set(cl, (clusterCounts.get(cl) || 0) + 1);
    });
    const clusters = Array.from(clusterCounts.keys()).sort((a, b) => a.localeCompare(b, "zh"));
    if (clusters.length) {
      h += '<div class="cluster-bar">' +
        '<button class="cluster-chip ' + (ui.activeCluster === "all" ? "active" : "") + '" data-action="cluster-select" data-cluster="all">全部<span class="chip-count">' + catScoped.length + '</span></button>';
      clusters.forEach(cl => {
        h += '<button class="cluster-chip ' + (ui.activeCluster === cl ? "active" : "") + '" data-action="cluster-select" data-cluster="' + esc(cl) + '">' +
          esc(cl) + '<span class="chip-count">' + clusterCounts.get(cl) + '</span></button>';
      });
      h += '</div>';
    }

    let list = catScoped;
    if (ui.activeCluster !== "all") {
      list = list.filter(i => (i.cluster || "").trim() === ui.activeCluster);
    }
    if (ui.insightSearch.trim()) {
      const q = ui.insightSearch.trim().toLowerCase();
      list = list.filter(i => (i.title + " " + i.content + " " + (i.cluster || "") + " " + (i.source || "")).toLowerCase().includes(q));
    }
    list.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));

    if (!list.length) {
      h += '<div class="card empty-state"><div class="empty-icon">✦</div><p>' +
        (ui.insightSearch ? "没有匹配的见解" : "这里还没有记录，点「记一条」开始积累吧") + '</p></div>';
    } else {
      h += '<div class="insight-grid">';
      list.forEach(i => {
        const cat = catById(i.categoryId);
        const color = insightCatColor(i.categoryId);
        const soft = hexToRgba(color, .14);
        const tags = [];
        const showCat = ui.activeCat === "all" && cat;
        const clusterText = (i.cluster || "").trim();
        // 仅在二级筛选为「全部」时标注具体聚类；选中某个具体聚类时，条目都属于该聚类，无需重复标注
        const showCluster = ui.activeCluster === "all" && clusterText;
        if (showCat) tags.push('<span class="insight-entry-cat" style="background:' + soft + ';color:' + color + '">' + insightCatIcon(cat.name) + esc(cat.name) + '</span>');
        // 一级类别也在场时用层级箭头连接，明确二级从属于一级
        if (showCluster) tags.push('<span class="insight-entry-cluster">' + (showCat ? '<span class="sep">›</span>' : '') + esc(clusterText) + '</span>');
        const expanded = !!ui.expandedInsights[i.id];
        h += '<div class="card insight-entry' + (expanded ? " expanded" : "") + '" style="--cat-color:' + color + ';--cat-soft:' + soft + '">' +
          '<div class="insight-entry-clip">' +
            '<div class="insight-entry-head">' +
              '<span class="insight-entry-badge">' + insightCatIcon((cat && cat.name) || "") + '</span>' +
              '<div class="insight-entry-title">' + esc(i.title) + '</div>' +
              '<div class="insight-entry-meta">' + esc(i.date || "") + '</div>' +
            '</div>' +
            (tags.length ? '<div class="insight-entry-tags">' + tags.join("") + '</div>' : '') +
            (i.content ? '<div class="insight-entry-body">' + esc(i.content) + '</div>' : '') +
            sourceHtml(i.source) +
          '</div>' +
          '<button class="insight-expand-btn" data-action="insight-expand" data-id="' + i.id + '">' + (expanded ? "收起全部" : "点击全部") + '</button>' +
          '<div class="insight-entry-foot">' +
            '<button class="icon-btn" data-action="insight-to-review" data-id="' + i.id + '" title="加入复习池">' + reviewSvg() + '</button>' +
            '<button class="icon-btn" data-action="edit-insight" data-id="' + i.id + '" title="编辑">' + editSvg() + '</button>' +
            '<button class="icon-btn danger" data-action="delete-insight" data-id="' + i.id + '" title="删除">' + trashSvg() + '</button>' +
          '</div>' +
        '</div>';
      });
      h += '</div>';
    }
    h += '</div></div>';
    el.innerHTML = h;
    // 测量每条卡片内容是否超出固定高度，仅对超出的未展开卡片显示「点击全部」按钮
    el.querySelectorAll(".insight-entry").forEach(card => {
      if (card.classList.contains("expanded")) { card.classList.add("has-more"); return; }
      const clip = card.querySelector(".insight-entry-clip");
      if (clip && clip.scrollHeight > clip.clientHeight + 2) card.classList.add("has-more");
    });
  }

  /* ---------- Chart helpers ---------- */
  function buildCombinedHeat() {
    const today = todayStr();
    const now = parseDate(today);
    const y = now.getFullYear(), m = now.getMonth();
    const first = new Date(y, m, 1);
    const days = new Date(y, m + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7; // 周一为 0
    const colors = ["#ecece7", "#e3d9f7", "#b9a3ea", "#8b6fd1"];
    const textColors = ["var(--text-muted)", "var(--accent)", "#3b2b63", "#fff"];
    let cells = "";
    for (let i = 0; i < offset; i++) cells += '<div class="heat-day blank"></div>';
    for (let d = 1; d <= days; d++) {
      const ds = toDateStr(new Date(y, m, d));
      const future = ds > today;
      let count = 0;
      state.habits.forEach(h => { if ((state.checkins[h.id] || {})[ds]) count++; });
      const level = count === 0 ? 0 : count <= Math.ceil(state.habits.length / 3) ? 1 : count <= Math.ceil(state.habits.length * 2 / 3) ? 2 : 3;
      cells += '<div class="heat-day' + (ds === today ? " today-cell" : "") + (future ? " future" : "") + '" style="background:' + colors[level] + ';color:' + textColors[level] + '" title="' + ds + ' 打卡 ' + count + ' 项"><span class="hd-num">' + d + '</span></div>';
    }
    return {
      weekdays: '<div class="heat-wd-row">' + ["一", "二", "三", "四", "五", "六", "日"].map(w => '<span>' + w + '</span>').join("") + '</div>',
      cells,
      range: y + "年" + (m + 1) + "月"
    };
  }
  function weeklyActivity() {
    // 按自然周（周一至周日）展示，与心情/睡眠波动图口径一致
    const start = weekMonday(0);
    const today = todayStr();
    const days = [];
    for (let i = 0; i < 7; i++) {
      const ds = addDays(start, i);
      let checkins = 0;
      state.habits.forEach(h => { if ((state.checkins[h.id] || {})[ds]) checkins++; });
      const todosDone = state.todos.filter(t => t.done && t.date === ds).length;
      const insights = state.insights.filter(x => x.date === ds).length;
      const rv = state.reviewLog[ds] || {};
      const journal = state.journalLogs.filter(x => x.date === ds).length;
      const total = checkins + todosDone + insights + (rv.total || 0) + journal;
      days.push({ ds, label: weekdayCN(ds).replace("周", ""), total, future: ds > today });
    }
    return days;
  }

  // 按日期确定性取模：同一天稳定不跳动，但每天/不同时段换不同鼓励语
  function daySeed() {
    const d = new Date();
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  }
  function pickByDay(arr, salt) {
    return arr[(daySeed() + (salt || 0)) % arr.length];
  }
  // 按时段 + 当天状态生成个性化、活泼的问候与鼓励语
  function heroMessage(openTodos, checkedToday, due, habitsLen) {
    const hour = new Date().getHours();
    const bands = [
      { from: 0,  to: 5,  greet: "夜猫子", cheers: ["别硬撑啦，早点睡也是一种自律", "星星都睡了，你也该歇一歇", "这么晚还在忙呀，记得留点睡眠给自己", "今天已经够努力了，剩下的交给明天"] },
      { from: 5,  to: 8,  greet: "起得真早", cheers: ["清晨的时光最属于自己，慢慢来", "趁世界还没吵醒，先按自己的节奏开始", "早起的这份安静，是给自己的礼物"] },
      { from: 8,  to: 11, greet: "早上好",   cheers: ["给今天挑一件最想完成的事吧", "状态正好，先从重要的事开始", "新的一天，一点点笃定就够啦", "把今天过扎实，比什么都强"] },
      { from: 11, to: 14, greet: "中午好",   cheers: ["记得好好吃饭，也给自己放个小空", "到半程啦，补点能量再继续", "午安，节奏稳稳的，进度也没落下", "歇一歇，下午会更有精神"] },
      { from: 14, to: 18, greet: "下午好",   cheers: ["来杯水，把注意力收回到手头", "趁光线正好，再推进一点点", "别急，一件一件来就很棒", "午后适合专注，挑件小事收掉它"] },
      { from: 18, to: 22, greet: "晚上好",   cheers: ["收个尾，看看今天攒下的收获", "没做完的留给明天，今晚先安心", "复习几条、记一笔，慢慢沉淀", "忙了一天，给自己一点松弛感"] },
      { from: 22, to: 24, greet: "夜深了",   cheers: ["该收工啦，睡眠也是生产力", "今天到此为止，好好睡一觉", "夜色安静，别再跟自己较劲了", "把灯关掉，明天又是新的一页"] }
    ];
    const band = bands.find(b => hour >= b.from && hour < b.to) || bands[0];
    const cheer = pickByDay(band.cheers, band.from);
    let note;
    if (due > 0) note = "有 " + due + " 条知识点等你回顾，几分钟就好";
    else if (habitsLen && checkedToday === habitsLen) note = "今日打卡全勤，这个节奏很稳";
    else if (state.todos.length && openTodos.length === 0) note = "待办全部清空，给自己点个赞";
    else note = pickByDay(["每一步都算数", "慢慢来，比较快", "把注意力留给重要的事", "你的坚持与积累一目了然"], 99);
    return { greet: band.greet, cheer, note };
  }

  // 本周（周一至周日）涉及的待办完成率
  function weeklyTodoRate() {
    const start = weekMonday(0);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const ids = new Set();
    state.todos.forEach(t => {
      if (dates.some(d => todoOnDate(t, d))) ids.add(t.id);
    });
    const list = state.todos.filter(t => ids.has(t.id));
    const done = list.filter(t => t.done).length;
    return { rate: list.length ? Math.round(done / list.length * 100) : 0, done, total: list.length };
  }
  // 保存当天指标快照，供「较昨日」对比
  function snapshotDailyStats(today, vals) {
    state.dailyStats = state.dailyStats || {};
    if (state.dailyStats[today]) return state.dailyStats[today];
    state.dailyStats[today] = vals;
    markChanged();
    return vals;
  }
  // 生成「↑ +1 较昨日」之类的小标签
  function deltaTag(cur, prev) {
    if (prev == null) return "";
    const d = cur - prev;
    if (d === 0) return '<em class="chip-delta flat">较昨日持平</em>';
    return '<em class="chip-delta ' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "↑ +" + d : "↓ " + d) + ' 较昨日</em>';
  }
  // 总览各面板标题小图标
  function panelIcon(name) {
    const p = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">';
    const icons = {
      focus:   '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
      active:  '<path d="M4 20V10M9 20V4M14 20v-7M19 20V8"/>',
      heat:    '<rect x="3" y="3" width="4" height="4" rx="1"/><rect x="10" y="3" width="4" height="4" rx="1"/><rect x="17" y="3" width="4" height="4" rx="1"/><rect x="3" y="10" width="4" height="4" rx="1"/><rect x="10" y="10" width="4" height="4" rx="1"/><rect x="17" y="10" width="4" height="4" rx="1"/><rect x="3" y="17" width="4" height="4" rx="1"/><rect x="10" y="17" width="4" height="4" rx="1"/><rect x="17" y="17" width="4" height="4" rx="1"/>',
      mastery: '<path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
      todo:    '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
      review:  '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
      mood:    '<path d="M3 14c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/><path d="M3 8c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/>',
      days:    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="M12 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" stroke="none"/>',
      spark:   '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>'
    };
    return '<span class="panel-ico">' + p + (icons[name] || "") + '</svg></span>';
  }
  function panelTitle(icon, title, subHtml) {
    return '<div class="panel-title"><span class="pt-left">' + panelIcon(icon) + '<span>' + title + '</span></span>' + (subHtml || "") + '</div>';
  }

  /* ---------- View: Overview ---------- */
  function renderOverview(el) {
    const today = todayStr();
    const yest = addDays(today, -1);
    const openTodos = state.todos.filter(t => !t.done);
    const doneTodos = state.todos.length - openTodos.length;
    // 「今日待办」圆环只统计当日应显示的待办完成情况（不含其他日期的任务）
    const dayTodos = todosOn(today);
    const doneTodosToday = dayTodos.filter(t => t.done).length;
    const todoRate = dayTodos.length ? Math.round(doneTodosToday / dayTodos.length * 100) : 0;
    // 「本周待办」圆环按全部待办统计整体完成率（用户选定口径：清单里所有待办）
    const allTodoRate = state.todos.length ? Math.round(doneTodos / state.todos.length * 100) : 0;
    const checkedToday = state.habits.filter(h => (state.checkins[h.id] || {})[today]).length;
    const checkedYest = state.habits.filter(h => (state.checkins[h.id] || {})[yest]).length;
    const bestStreak = state.habits.reduce((m, h) => Math.max(m, streakOf(h.id)), 0);
    const rstats = reviewStats();
    const due = dueReviewCount();
    // 当日学习的新闻条数（按「完成学习」标记统计，而非新闻抓取条数）
    const todayNews = state.news.filter(n => (n.learnedDates || []).indexOf(today) >= 0).length;
    const yestNews = state.news.filter(n => (n.learnedDates || []).indexOf(yest) >= 0).length;
    // 较昨日：优先取当天快照，缺失时按现有数据估算（如昨日打卡、昨日新闻）
    const snap = state.dailyStats || {};
    const prevSnap = snap[yest];
    const openTodosYest = prevSnap ? prevSnap.openTodos : (openTodos.length + doneTodos - state.todos.filter(t => t.createdAt && toDateStr(new Date(t.createdAt)) === today).length);
    const dueYest = prevSnap ? prevSnap.due : state.reviewPool.filter(p => p.due && p.due <= yest).length;
    snapshotDailyStats(today, { openTodos: openTodos.length, checked: checkedToday, due, news: todayNews, learnedNews: todayNews });
    // 圆环完成率：今日打卡 / 新闻学习 / 今日复习
    const checkinRate = state.habits.length ? Math.round(checkedToday / state.habits.length * 100) : 0;
    const todayAllNews = state.news.filter(n => n.date === today).length;
    const newsDenom = Math.max(todayAllNews, todayNews);
    const newsRate = newsDenom ? Math.round(todayNews / newsDenom * 100) : 0;
    const reviewedToday = (state.reviewLog[today] || {}).total || 0;
    const reviewRate = (reviewedToday + due) ? Math.round(reviewedToday / (reviewedToday + due) * 100) : 0;
    const hero = heroMessage(openTodos, checkedToday, due, state.habits.length);

    let h = '<div class="overview-hero">' +
      '<div class="card hero-card"><div class="hero-greet">' + esc(hero.greet) + '，' + esc(hero.cheer) + '</div>' +
        '<div class="hero-sub">' + esc(today) + ' · ' + weekdayCN(today) + ' · ' + esc(hero.note) + '</div>' +
        '<div class="hero-chips">' +
          '<span class="hero-chip"><span class="chip-label">待办 <strong>' + openTodos.length + '</strong> 项未完成</span>' + deltaTag(openTodos.length, openTodosYest) + '</span>' +
          '<span class="hero-chip"><span class="chip-label">今日打卡 <strong>' + checkedToday + '/' + state.habits.length + '</strong></span>' + deltaTag(checkedToday, checkedYest) + '</span>' +
          '<span class="hero-chip"><span class="chip-label">待复习 <strong>' + due + '</strong> 条</span>' + deltaTag(due, dueYest) + '</span>' +
          '<span class="hero-chip"><span class="chip-label">今日学习新闻 <strong>' + todayNews + '</strong> 条</span>' + deltaTag(todayNews, yestNews) + '</span>' +
        '</div></div>' +
      '<div class="card panel focus-panel">' + panelTitle("focus", "待办达成", '<span class="sub">完成率</span>') +
        '<div class="focus-rings">' +
          '<div class="focus-ring-item">' + ringSvg(todoRate, '#8b6fd1') +
            '<div class="focus-ring-label">今日待办</div><div class="focus-ring-sub">已完成 ' + doneTodosToday + ' / ' + dayTodos.length + ' 项</div></div>' +
          '<div class="focus-ring-item">' + ringSvg(allTodoRate, '#4a80b5') +
            '<div class="focus-ring-label">本周待办</div><div class="focus-ring-sub">已完成 ' + doneTodos + ' / ' + state.todos.length + ' 项</div></div>' +
          '<div class="focus-ring-item">' + ringSvg(checkinRate, '#3f8a67') +
            '<div class="focus-ring-label">今日打卡</div><div class="focus-ring-sub">已打卡 ' + checkedToday + ' / ' + state.habits.length + ' 项</div></div>' +
          '<div class="focus-ring-item">' + ringSvg(newsRate, '#c4853f') +
            '<div class="focus-ring-label">新闻学习</div><div class="focus-ring-sub">已学习 ' + todayNews + ' / ' + newsDenom + ' 条</div></div>' +
          '<div class="focus-ring-item">' + ringSvg(reviewRate, '#c4567a') +
            '<div class="focus-ring-label">今日复习</div><div class="focus-ring-sub">已复习 ' + reviewedToday + ' / ' + (reviewedToday + due) + ' 条</div></div>' +
        '</div></div>' +
      '</div>';

    h += '<div class="stat-grid">' +
      '<div class="card stat-card success"><div class="stat-label">最长连续打卡</div><div class="stat-value">' + bestStreak + '<small>天</small></div><div class="stat-trend">共 ' + state.habits.reduce((s, x) => s + totalOf(x.id), 0) + ' 次打卡</div></div>' +
      '<div class="card stat-card accent"><div class="stat-label">Insight 积累</div><div class="stat-value">' + state.insights.length + '<small>条</small></div><div class="stat-trend">' + state.insightCategories.length + ' 个类别</div></div>' +
      '<div class="card stat-card"><div class="stat-label">累计复习</div><div class="stat-value">' + rstats.total + '<small>次</small></div><div class="stat-trend">复习池 ' + rstats.poolSize + ' 条</div></div>' +
      '<div class="card stat-card"><div class="stat-label">坚持回顾</div><div class="stat-value">' + rstats.days + '<small>天</small></div><div class="stat-trend">当前连续 ' + rstats.streak + ' 天</div></div>' +
      '</div>';

    const revTotal = rstats.total || 1;
    const weekAct = weeklyActivity();
    const weekActMax = Math.max(4, ...weekAct.map(x => x.total));
    const todayTodos = state.todos.filter(t => todoOnDate(t, today)).sort(compareTodos);
    const dueAll = dueReviewItems();
    const chart = moodSleepChart();
    const moreHint = (n, action, label) => n > 0 ? '<button class="ov-more" data-action="' + action + '">还有 ' + n + ' 条 · ' + label + ' ›</button>' : '';

    // 左右成对排列：每行左右两个卡片等高对齐，末尾也对齐
    h += '<div class="overview-rows">';

    // 行 1：本周活跃度 | 今日待办
    h += '<div class="ov-row">' +
      '<div class="card panel">' + panelTitle("active", "本周活跃度", '<span class="sub">' + weekAct[0].ds.slice(5).replace("-", "/") + ' – ' + weekAct[6].ds.slice(5).replace("-", "/") + '</span>') +
        '<div class="week-bars">' + weekAct.map(d => {
          const pct = Math.round(d.total / weekActMax * 100);
          return '<div class="week-bar-col"><div class="week-bar ' + (d.total ? "" : "week-bar-zero") + (d.future ? " week-bar-future" : "") + '" style="height:' + Math.max(pct, d.total ? 8 : 3) + '%" title="' + d.ds + ' · ' + d.total + ' 项' + (d.future ? '（未到）' : '') + '"></div><div class="week-bar-lbl">' + d.label + '</div></div>';
        }).join("") + '</div></div>' +
      '<div class="card panel">' + panelTitle("todo", "今日待办", '<button class="btn btn-sm btn-ghost" data-view="todos">查看全部 ›</button>') +
        (todayTodos.length
          ? todayTodos.slice(0, 4).map(t => {
              const prog = todoProgress(t, today);
              return '<div class="overview-list-item"><span class="dot" style="background:' + (t.done ? "var(--success)" : PRIORITY_META[todoPriority(t)].color) + '"></span>' +
                '<span class="t">' + esc(t.title) + '</span><span class="v">' + (prog.multi ? "第 " + prog.passed + "/" + prog.span + " 天" : (t.date ? esc(t.date.slice(5)) : "未排期")) + '</span></div>';
            }).join("") + moreHint(todayTodos.length - 4, "ov-goto-todos", "查看全部")
          : '<div class="ov-empty">待办都完成啦 ✨</div>') +
      '</div></div>';

    // 行 2：打卡热力总览 | 待复习知识点
    const heat = buildCombinedHeat();
    h += '<div class="ov-row">' +
      '<div class="card panel">' + panelTitle("heat", "打卡热力总览", '<span class="sub">' + heat.range + '</span>') +
        '<div class="heat-cal">' +
          heat.weekdays +
          '<div class="heat-month-grid">' + heat.cells + '</div>' +
        '</div>' +
        '<div class="heatmap-legend"><span>少</span><span class="heat-cell" style="background:#ecece7"></span>' +
          '<span class="heat-cell" style="background:#e3d9f7"></span><span class="heat-cell" style="background:#b9a3ea"></span>' +
          '<span class="heat-cell" style="background:#8b6fd1"></span><span>多</span>' +
          '<span class="heat-legend-tip">每格一天 · 悬停看详情</span></div></div>' +
      '<div class="card panel">' + panelTitle("review", "待复习知识点", '<button class="btn btn-sm btn-ghost" data-view="review">去复习 ›</button>') +
        (dueAll.length
          ? dueAll.slice(0, 4).map(p =>
              '<div class="overview-list-item"><span class="dot" style="background:var(--accent)"></span><span class="t">' + esc(p.title) + '</span><span class="v">第 ' + ((p.box || 0) + 1) + ' 阶</span></div>'
            ).join("") + moreHint(dueAll.length - 4, "ov-goto-review", "去复习")
          : '<div class="ov-empty">' + (rstats.poolSize ? "今日复习已完成 🎉" : "还没有知识点，去 Insight 或新闻里「加入复习」吧") + '</div>') +
      '</div></div>';

    // 行 3：复习掌握情况 | 心情与睡眠波动
    const rememberRate = rstats.total ? Math.round(rstats.remember / rstats.total * 100) : 0;
    h += '<div class="ov-row">' +
      '<div class="card panel">' + panelTitle("mastery", "复习掌握情况", '<button class="btn btn-sm btn-ghost" data-view="review">去复习回顾 ›</button>') +
        '<div class="mastery-summary"><div class="mastery-rate">' + rememberRate + '<small>%</small></div>' +
          '<div class="mastery-note"><b>记住率</b><span>' + (rstats.total ? ('共 ' + rstats.total + ' 次 · ' + rstats.remember + ' 次记住 · 当前待复习 ' + due + ' 条') : '还没有复习记录，去「复习回顾」开始吧') + '</span></div></div>' +
        '<div class="mastery-bars">' +
          barRow("记住了", rstats.remember, revTotal, "var(--success)") +
          barRow("模糊", rstats.fuzzy, revTotal, "var(--star)") +
          barRow("忘了", rstats.forgot, revTotal, "var(--danger)") +
        '</div>' +
      '</div>' +
      '<div class="card panel">' + panelTitle("mood", "心情与睡眠波动", '<button class="btn btn-sm btn-ghost" data-view="journal">身心手记 ›</button>') +
        (chart || '<div class="ov-empty">记录 2 天以上的心情或睡眠，这里就会出现波动曲线</div>') +
        weekWellbeingSummary(ui.trendWeekOffset || 0) +
      '</div></div>';

    // 行 4：重要日子（紧凑 2 列）| 积累速览（新增总览数据）
    const customMs = state.milestones.map(m => ({ m, days: dayDiff(today, m.date) }))
      .filter(x => x.days >= -3650 && x.days <= 3650);
    const festMs = builtinFestivals().map(f => ({ m: { title: f.title, date: f.date }, days: dayDiff(today, f.date) }));
    const upMilestones = customMs.concat(festMs).sort((a, b) => Math.abs(a.days) - Math.abs(b.days));
    const totalMinutes = state.habits.reduce((s, x) => s + minutesOf(x.id), 0);
    const pp = periodPrediction();
    const accumTiles = [
      { label: "灵感收集", val: state.inspirations.length, unit: "条", view: "inspiration" },
      { label: "成长复盘", val: state.retros.length, unit: "篇", view: "retro" },
      { label: "累计专注", val: totalMinutes >= 60 ? (totalMinutes / 60).toFixed(1) : totalMinutes, unit: totalMinutes >= 60 ? "小时" : "分钟", view: "habits" },
      { label: "新闻积累", val: state.news.length, unit: "条", view: "news" }
    ];
    h += '<div class="ov-row">' +
      '<div class="card panel">' + panelTitle("days", "重要日子", '<button class="btn btn-sm btn-ghost" data-action="ov-goto-days">身心手记 ›</button>') +
        (upMilestones.length
          ? '<div class="ov-days-strip">' + upMilestones.slice(0, 4).map(({ m, days }) =>
              '<div class="ov-day-chip"><span class="ov-day-num ' + (days === 0 ? "today" : days > 0 ? "future" : "past") + '">' + (days === 0 ? "今天" : Math.abs(days)) + (days === 0 ? "" : '<small>' + (days > 0 ? "天后" : "天前") + '</small>') + '</span>' +
              '<span class="ov-day-name">' + esc(m.title) + '</span><span class="ov-day-date">' + esc(m.date.slice(5)) + '</span></div>'
            ).join("") + '</div>' +
            (upMilestones.length > 4 ? '<button class="ov-more" data-action="ov-goto-days">还有 ' + (upMilestones.length - 4) + ' 个 · 查看全部 ›</button>' : '')
          : '<div class="ov-empty">还没有重要日子，去「身心手记 › 重要日子」添加吧</div>') +
      '</div>' +
      '<div class="card panel">' + panelTitle("spark", "积累速览", '<span class="sub">坚持的痕迹</span>') +
        '<div class="accum-grid">' + accumTiles.map(t =>
          '<button class="accum-tile" data-view="' + t.view + '"><span class="accum-val">' + t.val + '<small>' + t.unit + '</small></span><span class="accum-label">' + t.label + '</span></button>'
        ).join("") + '</div>' +
        '<div class="accum-foot">' + (pp.daysUntil != null && pp.daysUntil >= 0
          ? '距预测下次生理期约 <b>' + pp.daysUntil + '</b> 天'
          : '记录经期后可自动预测下次生理期') + '</div>' +
      '</div></div>';

    h += '</div>';
    el.innerHTML = h;
  }
  function barRow(label, val, total, color) {
    const pct = total ? Math.round(val / total * 100) : 0;
    return '<div class="bar-row"><span class="bar-label">' + label + '</span>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + color + '"></div></div>' +
      '<span class="bar-val">' + val + '</span></div>';
  }
  function ringSvg(pct, color) {
    const r = 38, c = 2 * Math.PI * r, off = c * (1 - pct / 100);
    return '<svg class="ring" viewBox="0 0 96 96"><circle cx="48" cy="48" r="' + r + '" fill="none" stroke="var(--surface-hover)" stroke-width="9"/>' +
      '<circle cx="48" cy="48" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="9" stroke-linecap="round" ' +
      'stroke-dasharray="' + c + '" stroke-dashoffset="' + off + '" transform="rotate(-90 48 48)"/>' +
      '<text x="48" y="53" text-anchor="middle" font-size="18" font-weight="700" fill="var(--text)">' + pct + '%</text></svg>';
  }

  /* ---------- View: Journal (身心手记) ---------- */
  const MOODS = [
    ["great", "很好", "😊"], ["good", "不错", "🙂"], ["ok", "一般", "😐"],
    ["tired", "疲惫", "😴"], ["low", "低落", "😔"], ["anxious", "焦虑", "😰"]
  ];
  function moodName(k) { const m = MOODS.find(x => x[0] === k); return m ? m[2] + " " + m[1] : ""; }
  const MOOD_SCORE = { great: 6, good: 5, ok: 4, tired: 3, low: 2, anxious: 1 };
  function weekMonday(offset) {
    const d = new Date();
    const wd = (d.getDay() + 6) % 7; // 周一为起点
    d.setDate(d.getDate() - wd + offset * 7);
    return toDateStr(d);
  }
  function moodSleepChart() {
    const offset = ui.trendWeekOffset || 0;
    const start = weekMonday(offset);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const end = dates[6];
    const byDate = {};
    state.journalLogs.forEach(l => { if (l && l.date) byDate[l.date] = l; });
    const logs = dates.map(ds => byDate[ds] || null);
    const hasAny = logs.some(l => l && (l.mood || l.sleepHours));

    const W = 320, H = 148, padL = 28, padR = 16, padT = 14, padB = 24;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const xAt = i => padL + plotW * i / 6;
    const segLine = pts => pts.length >= 2 ? '<polyline points="' + pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") + '" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' : "";

    const single = (opts) => {
      const { title, color, legend, getVal, yOf, yTop, yBot, tip } = opts;
      let grid = "";
      [0, 0.5, 1].forEach(f => {
        const y = padT + plotH * f;
        grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4"/>';
      });
      // 只在「相邻两天都有记录」时连线，无记录的日期留白、不跨越画曲线
      let paths = "", dots = "", xLbls = "";
      let seg = [];
      logs.forEach((l, i) => {
        const x = xAt(i);
        const v = l ? getVal(l) : null;
        if (v == null) { if (seg.length) { paths += segLine(seg); seg = []; } }
        else {
          const y = yOf(v);
          seg.push([x, y]);
          dots += '<circle cx="' + x + '" cy="' + y + '" r="3.4" fill="' + color + '" stroke="#fff" stroke-width="1.5"><title>' + esc(dates[i]) + ' ' + esc(tip(l, v)) + '</title></circle>';
        }
        xLbls += '<text x="' + x + '" y="' + (H - 6) + '" text-anchor="middle" font-size="8.8" fill="var(--text-muted)">' + esc(dates[i].slice(5).replace("-", "/")) + '</text>';
      });
      if (seg.length) paths += segLine(seg);
      return '<div class="trend-chart trend-chart-mini">' +
        '<div class="trend-mini-title"><i style="background:' + color + '"></i>' + title + '<span class="trend-mini-legend">' + legend + '</span></div>' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' +
          grid +
          '<text x="' + (padL - 5) + '" y="' + (padT + 4) + '" text-anchor="end" font-size="9" fill="var(--text-muted)">' + yTop + '</text>' +
          '<text x="' + (padL - 5) + '" y="' + (padT + plotH) + '" text-anchor="end" font-size="9" fill="var(--text-muted)">' + yBot + '</text>' +
          '<g stroke="' + color + '">' + paths + '</g>' +
          dots + xLbls +
        '</svg></div>';
    };

    const weekTag = offset === 0 ? "本周" : offset === -1 ? "上周" : offset === 1 ? "下周" : "";
    const nav = '<div class="trend-week-nav">' +
      '<button class="cal-nav-btn" data-action="trend-prev" title="上一周">‹</button>' +
      '<span class="trend-week-label">' + esc(start.slice(5).replace("-", "/") + " – " + end.slice(5).replace("-", "/")) + (weekTag ? ' <em>' + weekTag + '</em>' : '') + '</span>' +
      '<button class="cal-nav-btn" data-action="trend-next" title="下一周">›</button>' +
      (offset !== 0 ? '<button class="cal-nav-today" data-action="trend-today">本周</button>' : '') +
      '</div>';
    const moodChart = single({
      title: "心情波动", color: "#e8a33d", legend: "低落 → 很好",
      getVal: l => (l.mood && MOOD_SCORE[l.mood] != null ? MOOD_SCORE[l.mood] : null),
      yOf: v => padT + plotH * (1 - (v - 1) / 5), yTop: "好", yBot: "低",
      tip: (l, v) => "心情 " + moodName(l.mood)
    });
    const sleepChart = single({
      title: "睡眠时长", color: "#4a80b5", legend: "0–12 小时",
      getVal: l => (l.sleepHours && !isNaN(Number(l.sleepHours)) ? Number(l.sleepHours) : null),
      yOf: v => padT + plotH * (1 - Math.min(12, Math.max(0, v)) / 12), yTop: "12h", yBot: "0h",
      tip: (l, v) => "睡眠 " + v + " 小时"
    });
    return '<div class="trend-week-head">' + nav +
      (!hasAny ? '<span class="trend-empty-hint">这周还没有记录</span>' : '') + '</div>' +
      '<div class="trend-charts-row">' + moodChart + sleepChart + '</div>';
  }

  function weekWellbeingSummary(offset) {
    const start = weekMonday(offset || 0);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const byDate = {};
    state.journalLogs.forEach(l => { if (l && l.date) byDate[l.date] = l; });
    const logs = dates.map(ds => byDate[ds]).filter(Boolean);
    const recDays = logs.filter(l => l.mood || l.sleepHours).length;
    const sleeps = logs.map(l => Number(l.sleepHours)).filter(v => !isNaN(v) && v > 0);
    const avgSleep = sleeps.length ? (sleeps.reduce((a, b) => a + b, 0) / sleeps.length).toFixed(1) + '<small>小时</small>' : '—';
    const moods = logs.map(l => MOOD_SCORE[l.mood]).filter(v => v != null);
    const avgMood = moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : null;
    const moodWord = avgMood == null ? '—' : (avgMood >= 5 ? '不错' : avgMood >= 4 ? '平稳' : avgMood >= 3 ? '偏低' : '需关照');
    return '<div class="wb-week-summary">' +
      '<div class="wb-sum-item"><span class="wb-sum-val">' + recDays + '<small>天</small></span><span class="wb-sum-label">本周记录</span></div>' +
      '<div class="wb-sum-item"><span class="wb-sum-val">' + avgSleep + '</span><span class="wb-sum-label">平均睡眠</span></div>' +
      '<div class="wb-sum-item"><span class="wb-sum-val">' + moodWord + '</span><span class="wb-sum-label">心情倾向</span></div>' +
      '</div>';
  }

  function renderJournal(el) {
    const tabs = [["daily", "状态记录"], ["period", "生理期与预测"], ["days", "重要日子 · 倒计时"]];
    let h = '<div class="journal-tabs">' + tabs.map(([k, label]) =>
      '<button class="journal-tab ' + (ui.journalTab === k ? "active" : "") + '" data-action="journal-tab" data-tab="' + k + '">' + label + '</button>'
    ).join("") + '</div>';

    if (ui.journalTab === "daily") h += renderJournalDaily();
    else if (ui.journalTab === "period") h += renderJournalPeriod();
    else h += renderJournalDays();
    el.innerHTML = h;
  }

  // 明快动态渐变色带（低情绪 → 高情绪：柔蓝 → 天蓝 → 薄荷 → 嫩绿 → 明黄 → 暖橙），不沉重
  const MOOD_COLORS = { anxious: "#a3b1e0", low: "#9bc2e8", tired: "#a4d5cf", ok: "#a8d98a", good: "#f0d467", great: "#f5a94f" };
  const MOOD_ORDER = ["anxious", "low", "tired", "ok", "good", "great"];
  const MOOD_WORDS = { anxious: "很不愉快", low: "有点低落", tired: "有点疲惫", ok: "还算平静", good: "有点愉快", great: "非常愉快" };
  function lerpHex(a, b, t) {
    const pa = String(a || "#ffffff").replace("#", ""), pb = String(b || "#ffffff").replace("#", "");
    return "#" + [0, 2, 4].map(i => {
      const v = parseInt(pa.slice(i, i + 2), 16) + (parseInt(pb.slice(i, i + 2), 16) - parseInt(pa.slice(i, i + 2), 16)) * t;
      return Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
    }).join("");
  }
  // 滑块 0..100 → 连续渐变色 + 离散心情档位
  function moodSliderState(v) {
    const p = Math.max(0, Math.min(100, Number(v) || 0)) / 100 * (MOOD_ORDER.length - 1);
    const i = Math.min(MOOD_ORDER.length - 2, Math.floor(p)), f = p - i;
    const color = lerpHex(MOOD_COLORS[MOOD_ORDER[i]], MOOD_COLORS[MOOD_ORDER[i + 1]], f);
    const key = MOOD_ORDER[Math.round(p)];
    return { key, color, word: MOOD_WORDS[key], emoji: moodName(key).split(" ")[0] };
  }
  function moodSliderPos(key) {
    const i = MOOD_ORDER.indexOf(key);
    return i < 0 ? 50 : Math.round(i / (MOOD_ORDER.length - 1) * 100);
  }
  // 五瓣柔和波浪花瓣路径（极坐标平滑采样）
  function blobFlowerPath(R, petals, amp) {
    const N = 120, pts = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 - Math.PI / 2;
      const r = R * (1 + amp * Math.cos(petals * a));
      pts.push((110 + r * Math.cos(a)).toFixed(1) + "," + (110 + r * Math.sin(a)).toFixed(1));
    }
    return "M" + pts.join("L") + "Z";
  }
  const FLOWER_OUT = blobFlowerPath(84, 5, .11);
  const FLOWER_MID = blobFlowerPath(66, 5, .13);
  const FLOWER_IN  = blobFlowerPath(46, 5, .16);
  const FLOWER_STAR = (() => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 === 0 ? 8 : 3.4;
      pts.push((110 + r * Math.cos(a)).toFixed(1) + "," + (110 + r * Math.sin(a)).toFixed(1));
    }
    return "M" + pts.join("L") + "Z";
  })();
  function moodFlowerSvg() {
    return '<svg class="mood-blob" viewBox="0 0 220 220" aria-hidden="true">' +
      '<path class="mb-halo" d="' + FLOWER_OUT + '" fill="var(--mood-soft)"/>' +
      '<path class="mb-l1" d="' + FLOWER_OUT + '" fill="var(--mood-soft)" stroke="var(--mood-main)" stroke-width="1.4" stroke-opacity=".55"/>' +
      '<path class="mb-l2" d="' + FLOWER_MID + '" fill="var(--mood-mid)" stroke="var(--mood-main)" stroke-width="1.4" stroke-opacity=".7"/>' +
      '<path class="mb-l3" d="' + FLOWER_IN + '" fill="var(--mood-main)" fill-opacity=".72" stroke="var(--mood-deep)" stroke-width="1.2" stroke-opacity=".5"/>' +
      '<path class="mb-star" d="' + FLOWER_STAR + '" fill="#fff" fill-opacity=".92"/>' +
      '</svg>';
  }
  // 动态渐变花朵 + 情绪滑块（供弹窗与快捷记录复用）
  function moodSliderBlock(moodKey, idPrefix) {
    const pos = moodSliderPos(moodKey || "ok");
    const st = moodSliderState(pos);
    return '<div class="mood-hero" id="' + idPrefix + 'Hero" data-mood-key="' + esc(moodKey || "") + '">' +
      '<div class="mood-hero-title">' + esc(st.word) + '</div>' +
      '<div class="mood-blob-wrap">' + moodFlowerSvg() + '</div>' +
      '<div class="mood-hero-word" id="' + idPrefix + 'Word">' + esc(st.emoji + " " + st.word) + '</div>' +
      '<div class="mood-slider-row">' +
        '<input type="range" class="mood-range" id="' + idPrefix + 'Range" min="0" max="100" value="' + pos + '" />' +
      '</div>' +
      '<div class="mood-slider-ends"><span>非常不愉快</span><span>非常愉快</span></div>' +
      '<input type="hidden" id="' + idPrefix + 'Mood" value="' + esc(moodKey || "ok") + '" />' +
      '</div>';
  }
  function paintMoodHero(hero, v) {
    const st = moodSliderState(v);
    hero.style.setProperty("--mood-main", st.color);
    hero.style.setProperty("--mood-soft", lerpHex(st.color, "#ffffff", .72));
    hero.style.setProperty("--mood-mid", lerpHex(st.color, "#ffffff", .38));
    hero.style.setProperty("--mood-deep", lerpHex(st.color, "#000000", .16));
    hero.style.setProperty("--mood-bg1", lerpHex(st.color, "#ffffff", .80));
    hero.style.setProperty("--mood-bg2", lerpHex(st.color, "#ffffff", .94));
    hero.dataset.moodKey = st.key;
    const word = hero.querySelector(".mood-hero-word");
    const title = hero.querySelector(".mood-hero-title");
    if (word) word.textContent = st.emoji + " " + st.word;
    if (title) title.textContent = st.word;
    const hidden = hero.querySelector("input[type=hidden]");
    if (hidden) hidden.value = st.key;
    return st;
  }
  function bindMoodSlider(prefix) {
    const hero = document.getElementById(prefix + "Hero");
    const range = document.getElementById(prefix + "Range");
    if (!hero || !range) return;
    paintMoodHero(hero, range.value);
    range.addEventListener("input", () => paintMoodHero(hero, range.value));
  }
  function moodColor(k) { return MOOD_COLORS[k] || "#c9c6d8"; }
  function moodLabel(k) { const m = MOODS.find(x => x[0] === k); return m ? m[1] : ""; }

  function renderJournalDaily() {
    let h = '<div class="journal-subtabs">' +
      '<button class="' + (ui.journalDailyTab === "record" ? "active" : "") + '" data-action="journal-daily-tab" data-tab="record">记录 · 碎碎念</button>' +
      '<button class="' + (ui.journalDailyTab === "stats" ? "active" : "") + '" data-action="journal-daily-tab" data-tab="stats">统计</button>' +
      '</div>';
    if (ui.journalDailyTab === "stats") return h + renderJournalStats();
    return h + renderJournalRecord();
  }

  // 小图标（碎碎念标签）
  function jtagIcon(kind) {
    const s = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
    if (kind === "sleep") return s + '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    if (kind === "illness") return s + '<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/></svg>';
    if (kind === "period") return s + '<path d="M12 21c-4-4-7-7.2-7-11a7 7 0 0 1 14 0c0 3.8-3 7-7 11z"/><path d="M12 10v4M10 12h4"/></svg>';
    return s + '<circle cx="12" cy="12" r="9"/></svg>';
  }
  // 子页 1：记录与碎碎念（心情足迹概览 + 情绪时间线手账）
  function renderJournalRecord() {
    const logs = state.journalLogs.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));
    const today = todayStr();
    const total = logs.length;
    // 连续记录天数（今天或昨天起往前）
    const dateSet = new Set(logs.map(l => l.date));
    let streak = 0, cur = dateSet.has(today) ? today : addDays(today, -1);
    while (dateSet.has(cur)) { streak++; cur = addDays(cur, -1); }
    // 最常见心情
    const moodCount = {};
    logs.forEach(l => { if (l.mood) moodCount[l.mood] = (moodCount[l.mood] || 0) + 1; });
    const topMood = Object.keys(moodCount).sort((a, b) => moodCount[b] - moodCount[a])[0] || "";

    // 顶部心情足迹概览（柔和渐变 + 统计 + 记一笔）
    let h = '<div class="journal-hero">' +
      '<div class="journal-hero-deco"></div>' +
      '<div class="journal-hero-main">' +
        '<div class="journal-hero-kicker">✿ 心情足迹</div>' +
        '<div class="journal-hero-title">把每一天的心情，都好好收着</div>' +
        '<div class="journal-hero-sub">' + (total ? '已写下 ' + total + ' 篇 · 那些细碎的瞬间，都是回望时的温柔' : '从今天起，记下第一份心情与碎碎念吧') + '</div>' +
      '</div>' +
      '<div class="journal-hero-stats">' +
        '<div class="jhero-stat"><b>' + total + '</b><span>篇记录</span></div>' +
        '<div class="jhero-stat"><b>' + streak + '</b><span>天连续</span></div>' +
        '<div class="jhero-stat jhero-mood"><b>' + (topMood ? moodName(topMood) : '—') + '</b><span>最常心情</span></div>' +
      '</div>' +
      '<button class="btn btn-primary btn-sm journal-hero-add" data-action="add-journal">+ 记一笔</button>' +
    '</div>';

    if (!logs.length) return h + '<div class="card empty-state"><div class="empty-icon">✿</div><p>记录一下今天的状态、心情和碎碎念吧</p><button class="btn btn-primary btn-sm" data-action="add-journal">+ 记第一笔</button></div>';

    // 每行两条记录，中间以曲线路线图串起表情节点
    function moodNodeOf(l) {
      const mo = MOODS.find(x => x[0] === l.mood);
      const mc = l.mood ? moodColor(l.mood) : "#c4bed4";
      return '<div class="mood-node" style="background:' + mc + '" title="' + esc(moodLabel(l.mood) || "未记心情") + '">' + (mo ? mo[2] : "·") + '</div>';
    }
    function moodCardOf(l) {
      const d = parseDate(l.date || todayStr());
      const dayNum = String(d.getDate()).padStart(2, "0");
      const ym = d.getFullYear() + "年" + (d.getMonth() + 1) + "月";
      const wk = weekdayCN(l.date);
      let timeStr = "";
      if (l.createdAt) {
        const t = new Date(l.createdAt);
        timeStr = " · " + pad(t.getHours()) + ":" + pad(t.getMinutes());
      }
      const mo = MOODS.find(x => x[0] === l.mood);
      const mc = l.mood ? moodColor(l.mood) : "#c4bed4";
      const soft = hexToRgba(mc, .22);
      const deep = lerpHex(mc, "#3a2f1e", .48);
      const moodBadge = l.mood
        ? '<span class="mood-pill" style="background:' + soft + ';color:' + deep + ';border-color:' + hexToRgba(mc, .45) + '"><span class="mood-pill-emoji">' + (mo ? mo[2] : "") + '</span><span class="mood-pill-label">' + esc(moodLabel(l.mood)) + '</span></span>'
        : '<span class="mood-pill none"><span class="mood-pill-emoji">·</span><span class="mood-pill-label">未记心情</span></span>';
      const tags = [];
      if (l.sleepHours) tags.push('<span class="jtag sleep">' + jtagIcon("sleep") + '睡眠 ' + esc(l.sleepHours) + ' 小时</span>');
      if (l.sleepQuality) tags.push('<span class="jtag sleep">' + jtagIcon("sleep") + esc(l.sleepQuality) + '</span>');
      if (l.illness) tags.push('<span class="jtag illness">' + jtagIcon("illness") + '生病：' + esc(l.illness) + '</span>');
      if (l.period) tags.push('<span class="jtag period">' + jtagIcon("period") + '生理期</span>');
      return '<div class="mood-card" style="--entry-color:' + mc + ';--entry-soft:' + soft + ';--entry-deep:' + deep + '">' +
        '<div class="mood-entry-head">' +
          '<span class="mood-card-face" style="background:' + mc + '">' + (mo ? mo[2] : "·") + '</span>' +
          '<div class="mood-entry-date"><span class="mood-day">' + dayNum + '</span>' +
            '<div class="mood-day-meta"><div class="mood-day-wk">' + esc(wk + timeStr) + '</div><div class="mood-ym">' + esc(ym) + '</div></div></div>' +
          '<div class="spacer"></div>' + moodBadge +
          '<div class="mood-entry-actions">' +
            '<button class="icon-btn" data-action="edit-journal" data-id="' + l.id + '" title="编辑">' + editSvg() + '</button>' +
            '<button class="icon-btn danger" data-action="delete-journal" data-id="' + l.id + '" title="删除">' + trashSvg() + '</button>' +
          '</div>' +
        '</div>' +
        (l.note ? '<div class="mood-entry-note">' + esc(l.note) + '</div>' : '<div class="mood-entry-note placeholder">这一天没有留下碎碎念…</div>') +
        (tags.length ? '<div class="journal-log-tags">' + tags.join("") + '</div>' : '') +
      '</div>';
    }
    h += '<div class="mood-timeline">';
    for (let g = 0; g < logs.length; g += 2) {
      const l1 = logs[g], l2 = logs[g + 1];
      const curve = '<div class="mood-curve">' +
        '<svg class="mood-curve-svg" viewBox="0 0 56 200" preserveAspectRatio="none" aria-hidden="true">' +
          '<path d="M28 0 C 6 40, 50 70, 28 100 C 6 130, 50 160, 28 200" fill="none" stroke="var(--accent-border)" stroke-width="2.4" stroke-linecap="round"/>' +
        '</svg>' +
        '<div class="mood-curve-nodes">' + moodNodeOf(l1) + (l2 ? moodNodeOf(l2) : '') + '</div>' +
      '</div>';
      h += '<div class="mood-row' + (l2 ? '' : ' is-single') + '">' +
        moodCardOf(l1) + curve + (l2 ? moodCardOf(l2) : '<div class="mood-card-spacer"></div>') +
      '</div>';
    }
    h += '</div>' +
      '<button class="mood-fab" data-action="add-journal" title="记一笔">+</button>';
    return h;
  }

  // 子页 2：统计（双曲线 + 年度心情热力图 + 年度心情统计）
  function renderJournalStats() {
    const chart = moodSleepChart();
    let h = '<div class="card panel trend-panel">' + panelTitle("mood", "心情与睡眠波动", '<span class="sub">按周查看 · 无记录日期不连线</span>') +
      (chart || '<div class="ov-empty">记录 2 天以上的心情或睡眠后，这里会出现波动曲线</div>') + '</div>';

    const yr = ui.moodStatYear;
    const isThisYear = yr === new Date().getFullYear();
    const yearNav = '<span class="period-cal-nav">' +
      '<button class="cal-nav-btn" data-action="mood-stat-prev" title="上一年">‹</button>' +
      '<span class="cal-month-label">' + yr + '</span>' +
      '<button class="cal-nav-btn" data-action="mood-stat-next" title="下一年">›</button>' +
      (isThisYear ? "" : '<button class="cal-nav-today" data-action="mood-stat-today">今年</button>') +
      '</span>';

    // 年度心情热力图：12 行（月）× 31 列（日）
    const byDate = {};
    state.journalLogs.forEach(l => { if (l && l.date && l.mood) byDate[l.date] = l.mood; });
    let rows = "";
    for (let m = 1; m <= 12; m++) {
      const dim = new Date(yr, m, 0).getDate();
      let cells = "";
      for (let day = 1; day <= 31; day++) {
        if (day > dim) { cells += '<span class="mhm-cell empty"></span>'; continue; }
        const ds = yr + "-" + pad(m) + "-" + pad(day);
        const mood = byDate[ds];
        const bg = mood ? moodColor(mood) : "#edecef";
        cells += '<span class="mhm-cell' + (mood ? " has" : "") + '" style="background:' + bg + '" title="' + ds + (mood ? ' · ' + moodLabel(mood) : ' · 未记录') + '"></span>';
      }
      rows += '<div class="mhm-row"><span class="mhm-month">' + m + '</span><div class="mhm-cells">' + cells + '</div></div>';
    }
    const legend = MOODS.map(([k, label, em]) =>
      '<span><i class="legend-sq" style="background:' + moodColor(k) + '"></i>' + em + ' ' + label + '</span>').join("");
    h += '<div class="card panel">' + panelTitle("heat", "年度心情热力图", yearNav) +
      '<div class="mood-heat-map">' + rows + '</div>' +
      '<div class="mood-heat-legend">' + legend + '<span><i class="legend-sq" style="background:#edecef"></i>未记录</span></div></div>';

    // 年度心情统计：按心情统计次数（按年 / 按月）
    const mode = ui.moodStatMode;
    const counts = {};
    MOODS.forEach(([k]) => counts[k] = 0);
    state.journalLogs.forEach(l => {
      if (!l || !l.mood || !l.date) return;
      if (l.date.slice(0, 4) !== String(yr)) return;
      if (mode === "month" && l.date.slice(5, 7) !== pad(new Date().getMonth() + 1)) return;
      if (counts[l.mood] != null) counts[l.mood]++;
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const max = Math.max(1, ...Object.values(counts));
    const modeSwitch = '<span class="period-cal-nav">' +
      '<button class="btn btn-sm ' + (mode === "year" ? "btn-primary" : "") + '" data-action="mood-stat-mode" data-mode="year">按年</button>' +
      '<button class="btn btn-sm ' + (mode === "month" ? "btn-primary" : "") + '" data-action="mood-stat-mode" data-mode="month">按月</button>' +
      yearNav + '</span>';
    h += '<div class="card panel">' + panelTitle("mastery", "心情统计", modeSwitch) +
      '<div class="mood-stat-rows">' + MOODS.map(([k, label, em]) => {
        const c = counts[k];
        const pct = total ? Math.round(c / max * 100) : 0;
        return '<div class="bar-row"><span class="bar-label">' + em + ' ' + label + '</span>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + moodColor(k) + '"></div></div>' +
          '<span class="bar-val">' + c + ' 次</span></div>';
      }).join("") + '</div>' +
      '<div class="ov-empty" style="padding-top:4px">' + (mode === "year" ? yr + " 年" : yr + " 年 " + (new Date().getMonth() + 1) + " 月") + ' 共记录 ' + total + ' 次心情</div></div>';
    return h;
  }

  function renderJournalPeriod() {
    const p = periodPrediction();
    let h = '<div class="section-head"><div class="section-title">生理期预测</div>' +
      '<div style="display:flex;gap:6px"><button class="btn btn-sm" data-action="period-config">周期设置</button>' +
      '<button class="btn btn-sm btn-primary" data-action="add-period">+ 记录经期</button></div></div>';
    h += '<div class="period-pred">' +
      '<div class="card stat-card accent"><div class="stat-label">下次预计开始</div><div class="stat-value" style="font-size:21px">' + (p.nextStart ? '<span class="pred-num">' + esc(p.nextStart.slice(5)) + '</span>' : "待记录") + '</div><div class="stat-trend">' + (p.daysUntil != null ? (p.daysUntil > 0 ? "还有 " + p.daysUntil + " 天" : p.daysUntil === 0 ? "就是今天" : "已推迟 " + (-p.daysUntil) + " 天") : "记录一次经期后自动预测") + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">平均周期 / 经期</div><div class="stat-value" style="font-size:21px"><span class="pred-num">' + p.cycleLen + '</span><small>天</small> / <span class="pred-num">' + p.periodLen + '</span><small>天</small></div><div class="stat-trend">' + (p.recs.length >= 2 ? "根据最近 " + p.recs.length + " 次自动估算" : "可在周期设置中调整") + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">周期第几天</div><div class="stat-value" style="font-size:21px">' + (p.cycleDay != null ? '第 <span class="pred-num">' + p.cycleDay + '</span> 天' : "—") + '</div><div class="stat-trend">' + (p.ovStart ? "易孕期约 " + p.fertileStart.slice(5) + " – " + p.fertileEnd.slice(5) : "") + '</div></div>' +
      '</div>';

    // 日历 + 经期记录 并排布局
    const now = new Date();
    const isThisMonth = ui.periodCalYear === now.getFullYear() && ui.periodCalMonth === now.getMonth();
    h += '<div class="period-lower">' +
      '<div class="card panel"><div class="panel-title">生理期日历 <span class="sub period-cal-nav">' +
        '<button class="cal-nav-btn" data-action="period-cal-prev" title="上个月">‹</button>' +
        '<span class="cal-month-label">' + ui.periodCalYear + ' 年 ' + (ui.periodCalMonth + 1) + ' 月</span>' +
        '<button class="cal-nav-btn" data-action="period-cal-next" title="下个月">›</button>' +
        (isThisMonth ? '' : '<button class="cal-nav-today" data-action="period-cal-today">本月</button>') +
      '</span></div>' +
        '<div class="cal-weekdays">' + ["一", "二", "三", "四", "五", "六", "日"].map(w => "<div>" + w + "</div>").join("") + '</div>' +
        '<div class="cal-grid">' + periodCalendarCells(p) + '</div>' +
        '<div class="period-cal-legend">' +
          '<span><i class="legend-sq" style="background:#c25183"></i>实际经期</span>' +
          '<span><i class="legend-sq" style="background:#f3c7da"></i>预测经期</span>' +
          '<span><i class="legend-sq" style="background:#e8e0fb"></i>易孕期</span>' +
          '<span><i class="legend-sq" style="background:#8b6fd1"></i>排卵日</span>' +
        '</div></div>' +
      '<div class="card panel"><div class="panel-title">经期记录 <span class="sub">共 ' + p.recs.length + ' 次 · 按时间排序</span></div>';
    if (!p.recs.length) h += '<div style="font-size:12.5px;color:var(--text-muted);padding:14px 2px">还没有记录，点「+ 记录经期」开始</div>';
    else {
      h += '<div class="period-rec-list">';
      // 按开始日期降序（最新在前），跨年份分组显示年份
      const sorted = p.recs.slice().sort((a, b) => (b.start || "").localeCompare(a.start || ""));
      let lastYear = null;
      sorted.forEach(r => {
        const yr = (r.start || "").slice(0, 4);
        if (yr !== lastYear) {
          h += '<div class="period-rec-year">' + esc(yr) + ' 年</div>';
          lastYear = yr;
        }
        const endStr = r.end ? (r.end.slice(0, 4) === yr ? r.end.slice(5) : r.end) : "";
        h += '<div class="period-rec-item">' +
          '<span class="period-rec-dot"></span>' +
          '<div class="period-rec-info"><div class="period-rec-date">' + esc(r.start) + (endStr ? " — " + esc(endStr) : "") + '</div>' +
          '<div class="period-rec-dur">' + (r.end ? (dayDiff(r.start, r.end) + 1) + " 天" : "进行中") + '</div></div>' +
          '<button class="icon-btn danger" data-action="delete-period" data-id="' + r.id + '" title="删除">' + trashSvg(true) + '</button>' +
          '</div>';
      });
      h += '</div>';
    }
    h += '</div></div>';
    return h;
  }

  function periodCalendarCells(p) {
    const today = todayStr();
    const year = ui.periodCalYear, month = ui.periodCalMonth;
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7; // 周一开头
    const total = Math.ceil((lead + daysInMonth) / 7) * 7;
    let cells = "";
    for (let i = 0; i < total; i++) {
      const d = new Date(year, month, 1 - lead + i);
      const ds = toDateStr(d);
      const inMonth = d.getMonth() === month && d.getFullYear() === year;
      let bg = "", title = ds;
      const inFertile = p.fertileStart && ds >= p.fertileStart && ds <= p.fertileEnd;
      const isOv = p.ovStart && ds >= p.ovStart && ds <= p.ovEnd;
      const predPeriod = p.nextStart && ds >= p.nextStart && ds < addDays(p.nextStart, p.periodLen);
      const actualPeriod = p.recs.some(r => ds >= r.start && ds <= (r.end || addDays(r.start, p.periodLen - 1)));
      if (actualPeriod) { bg = "#c25183"; title += " 经期"; }
      else if (predPeriod) { bg = "#f3c7da"; title += " 预测经期"; }
      else if (isOv) { bg = "#8b6fd1"; title += " 排卵期"; }
      else if (inFertile) { bg = "#e8e0fb"; title += " 易孕期"; }
      const cls = ["cal-cell", ds === today ? "today" : "", inMonth ? "" : "other-month"].join(" ");
      cells += '<div class="' + cls + '" style="min-height:46px;' + (bg ? "background:" + bg + ";opacity:1" : "") + '" title="' + title + '"><div class="cal-daynum"><span>' + d.getDate() + '</span></div></div>';
    }
    return cells;
  }

  /* ---------- 默认传统节日倒计时（公历固定 + 农历自动换算） ---------- */
  const FESTIVALS = [
    { key: "newyear",    name: "元旦",   solar: [1, 1],   color: "#8b6fd1" },
    { key: "spring",     name: "春节",   lunar: ["正月", 1],  color: "#c05d6b" },
    { key: "lantern",    name: "元宵节", lunar: ["正月", 15], color: "#b07a3e" },
    { key: "dragonboat", name: "端午节", lunar: ["五月", 5],  color: "#3f8a67" },
    { key: "qixi",       name: "七夕",   lunar: ["七月", 7],  color: "#c25183" },
    { key: "midautumn",  name: "中秋节", lunar: ["八月", 15], color: "#b07a3e" },
    { key: "national",   name: "国庆节", solar: [10, 1],  color: "#c05d6b" },
    { key: "christmas",  name: "圣诞节", solar: [12, 25], color: "#3f8a67" }
  ];
  const CN_LUNAR_FMT = (() => {
    try { return new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { year: "numeric", month: "numeric", day: "numeric" }); }
    catch (e) { return null; }
  })();
  const festivalCache = {};
  function hexToRgba(hex, a) {
    const c = String(hex || "#8b6fd1").replace("#", "");
    const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + a + ")";
  }
  function lunarFestivalSolar(ly, monthName, dayNum) {
    const key = ly + "|" + monthName + "|" + dayNum;
    if (key in festivalCache) return festivalCache[key];
    let found = "";
    if (CN_LUNAR_FMT) {
      const d = new Date(ly, 0, 1, 12), end = new Date(ly + 1, 0, 1);
      while (d < end) {
        const parts = CN_LUNAR_FMT.formatToParts(d);
        let ry = "", mo = "", da = "";
        parts.forEach(p => { if (p.type === "relatedYear") ry = p.value; else if (p.type === "month") mo = p.value; else if (p.type === "day") da = p.value; });
        if (Number(ry) === ly && mo === monthName && Number(da) === dayNum) { found = toDateStr(d); break; }
        d.setDate(d.getDate() + 1);
      }
    }
    festivalCache[key] = found;
    return found;
  }
  function festivalDate(f, y) {
    return f.solar ? (y + "-" + pad(f.solar[0]) + "-" + pad(f.solar[1])) : lunarFestivalSolar(y, f.lunar[0], f.lunar[1]);
  }
  function builtinFestivals() {
    const today = todayStr();
    const yr = new Date().getFullYear();
    const hidden = state.hiddenFestivals || [];
    const out = [];
    FESTIVALS.forEach(f => {
      if (hidden.includes(f.key)) return;
      let best = null;
      [yr - 1, yr, yr + 1, yr + 2].forEach(y => {
        const ds = festivalDate(f, y);
        if (!ds) return;
        const days = dayDiff(today, ds);
        if (days >= 0 && days <= 366 && (!best || days < best.days)) {
          best = { id: "festival-" + f.key, festivalKey: f.key, title: f.name, date: ds, days, color: f.color, isFestival: true };
        }
      });
      if (best) out.push(best);
    });
    return out.sort((a, b) => a.days - b.days);
  }

  function renderJournalDays() {
    let h = '<div class="section-head"><div class="section-title">重要日子 · 正数 / 倒计时</div>' +
      '<div style="display:flex;gap:6px">' +
      ((state.hiddenFestivals || []).length ? '<button class="btn btn-sm" data-action="restore-festivals">恢复默认节日</button>' : '') +
      '<button class="btn btn-sm btn-primary" data-action="add-milestone">+ 添加日子</button></div></div>';
    const today = todayStr();
    const custom = state.milestones.map(m => ({ m, days: dayDiff(today, m.date), isFestival: false }));
    const fest = builtinFestivals().map(f => ({ m: f, days: f.days, isFestival: true }));
    const list = custom.concat(fest).sort((a, b) => a.days - b.days);
    if (!list.length) return h + '<div class="card empty-state"><div class="empty-icon">◷</div><p>记录生日、纪念日、考试日、目标日……自动算已经多少天或还有多少天，还能上传图片做背景</p></div>';
    h += '<div class="days-grid">';
    list.forEach(({ m, days, isFestival }) => {
      const cls = days === 0 ? "today-evt" : days > 0 ? "future" : "past";
      const unit = days === 0 ? "就是今天" : days > 0 ? "天后" : "天前";
      const style = isFestival
        ? ' style="background:linear-gradient(145deg,' + hexToRgba(m.color, .16) + ',' + hexToRgba(m.color, .05) + ');border-color:' + hexToRgba(m.color, .28) + '"'
        : (m.image ? ' style="background-image:linear-gradient(180deg,rgba(30,22,45,.16) 0%,rgba(30,22,45,.62) 100%),url(' + esc(m.image) + ')"' : '');
      const numStyle = (m.image && m.accent) ? ' style="color:' + esc(m.accent) + '"'
        : (isFestival ? ' style="color:' + esc(m.color) + '"' : '');
      h += '<div class="days-tile ' + (m.image ? "has-img" : "") + (isFestival ? " is-festival" : "") + '"' + style + ' data-ms-id="' + m.id + '">' +
        '<div class="days-tile-actions">' +
          (isFestival ? '<span class="festival-tag" style="background:' + hexToRgba(m.color, .14) + ';color:' + esc(m.color) + '">节日</span>' : '') +
          (isFestival
            ? '<button class="icon-btn danger" data-action="hide-festival" data-id="' + esc(m.festivalKey) + '" title="隐藏此默认节日">' + trashSvg(true) + '</button>'
            : '<button class="icon-btn" data-action="edit-milestone" data-id="' + m.id + '" title="编辑">' + editSvg(true) + '</button>' +
              '<button class="icon-btn danger" data-action="delete-milestone" data-id="' + m.id + '" title="删除">' + trashSvg(true) + '</button>') +
        '</div>' +
        '<div class="days-tile-body">' +
          '<div class="days-num ' + cls + '"' + numStyle + '>' + (days === 0 ? "今天" : Math.abs(days)) +
            (days === 0 ? "" : '<small>' + unit + '</small>') + '</div>' +
          '<div class="days-info"><div class="name">' + esc(m.title) + '</div><div class="date">' + esc(m.date) + ' · ' + weekdayCN(m.date) + '</div></div>' +
        '</div>' +
      '</div>';
    });
    h += '</div>';
    // 兼容旧数据：有背景图但缺主色调时异步补算并回填
    state.milestones.forEach(m => {
      if (m.image && !m.accent) {
        dominantAccent(m.image, color => {
          if (!color) return;
          m.accent = color;
          const tile = document.querySelector('.days-tile[data-ms-id="' + m.id + '"] .days-num');
          if (tile) tile.style.color = color;
        });
      }
    });
    return h;
  }

  /* ---------- View: News ---------- */
  const NEWS_DIRS = ["经济", "金融", "商业", "前沿科技", "综合"];
  const NEWS_DIR_COLORS = {
    "经济": "#7b5cc4", "金融": "#3f8a67", "商业": "#b07a3e", "前沿科技": "#4a80b5", "综合": "#716a85"
  };
  function renderNews(el) {
    let h = '<div class="toolbar"><div class="news-direction-bar">' +
      '<button class="cluster-chip ' + (ui.newsDirection === "全部" ? "active" : "") + '" data-action="news-dir" data-dir="全部">全部<span class="chip-count">' + state.news.length + '</span></button>' +
      NEWS_DIRS.map(dir => {
        const cnt = state.news.filter(n => n.direction === dir).length;
        return '<button class="cluster-chip ' + (ui.newsDirection === dir ? "active" : "") + '" data-action="news-dir" data-dir="' + dir + '">' + dir + '<span class="chip-count">' + cnt + '</span></button>';
      }).join("") + '</div><div class="spacer"></div>' +
      '<button class="btn btn-sm btn-primary" data-action="add-news">+ 手动添加</button></div>';

    let list = state.news.filter(n => ui.newsDirection === "全部" || n.direction === ui.newsDirection);
    list.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));

    if (!list.length) {
      return el.innerHTML = h + '<div class="card empty-state"><div class="empty-icon">▤</div><p>还没有新闻。每日自动化会在每天早上把要闻与解读送到这里，也可以点「+ 手动添加」自己记一条</p></div>';
    }
    const today = todayStr();
    list.forEach(n => {
      const dirColor = NEWS_DIR_COLORS[n.direction] || "var(--accent)";
      const inPool = state.reviewPool.some(p => p.sourceType === "news" && p.sourceId === n.id);
      const learnedToday = (n.learnedDates || []).indexOf(today) >= 0;
      h += '<div class="card news-card' + (learnedToday ? ' is-learned' : '') + '">' +
        '<div class="news-card-head"><div class="news-title">' + esc(n.title) + '</div>' +
        '<span class="news-dir" style="background:' + dirColor + '1a;color:' + dirColor + '">' + esc(n.direction || "综合") + '</span></div>' +
        '<div class="news-meta"><span>' + esc(n.date || "") + '</span>' +
          (n.source ? '<span>来源：' + esc(n.source) + '</span>' : '') + '</div>' +
        (n.summary ? '<div class="news-summary">' + esc(n.summary) + '</div>' : '') +
        (n.analysis ? '<div class="news-analysis"><div class="lbl">专业判断与解读</div><div class="txt">' + esc(n.analysis) + '</div></div>' : '') +
        (n.sourceUrl ? '<div class="news-source">' + linkSvg() + ' <a href="' + esc(n.sourceUrl) + '" target="_blank" rel="noopener">查看原文 / 来源</a></div>' : '') +
        '<div class="news-foot">' +
          '<button class="btn btn-sm news-learn-btn' + (learnedToday ? ' learned' : '') + '" data-action="news-learned" data-id="' + n.id + '">' + (learnedToday ? '✓ 今日已学习' : '✓ 完成学习') + '</button>' +
          '<button class="btn btn-sm ' + (inPool ? "" : "btn-primary") + '" data-action="news-to-review" data-id="' + n.id + '" ' + (inPool ? "disabled" : "") + '>' + (inPool ? "✓ 已加入复习" : "+ 加入复习池") + '</button>' +
          '<div class="spacer"></div>' +
          '<button class="icon-btn" data-action="edit-news" data-id="' + n.id + '" title="编辑">' + editSvg() + '</button>' +
          '<button class="icon-btn danger" data-action="delete-news" data-id="' + n.id + '" title="删除">' + trashSvg() + '</button>' +
        '</div></div>';
    });
    el.innerHTML = h;
  }

  /* ---------- View: Inspiration ---------- */
  const INSP_TYPES = [["book", "书"], ["course", "课程"], ["podcast", "播客"], ["article", "长文章"], ["video", "视频"], ["other", "其他"]];
  const INSP_STATUS = [["want", "想看"], ["doing", "在看"], ["done", "已看"]];
  function inspTypeName(t) { const x = INSP_TYPES.find(a => a[0] === t); return x ? x[1] : "其他"; }
  function inspStatusName(s) { const x = INSP_STATUS.find(a => a[0] === s); return x ? x[1] : "想看"; }
  function renderInspiration(el) {
    let h = '<div class="toolbar">' +
      '<div class="segmented">' + [["all", "全部"], ["want", "想看"], ["doing", "在看"], ["done", "已看"]].map(([k, label]) =>
        '<button class="' + (ui.inspFilter === k ? "active" : "") + '" data-action="insp-filter" data-filter="' + k + '">' + label + '</button>'
      ).join("") + '</div><div class="spacer"></div>' +
      '<span class="badge badge-accent">共 ' + state.inspirations.length + ' 条</span>' +
      '<button class="btn btn-sm btn-primary" data-action="add-insp">+ 收集链接</button></div>';

    let list = state.inspirations.filter(x => ui.inspFilter === "all" || (x.status || "want") === ui.inspFilter);
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!list.length) return el.innerHTML = h + '<div class="card empty-state"><div class="empty-icon">⚑</div><p>把在各平台刷到、当下没时间看的书、课程、播客、长文链接先存进来，慢慢清</p></div>';
    list.forEach(x => {
      const status = x.status || "want";
      h += '<div class="card insp-card"><div class="insp-top">' +
        '<span class="insp-type">' + inspTypeName(x.type) + '</span>' +
        '<div class="insp-title">' + (x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title) + '</a>' : esc(x.title)) + '</div>' +
        '</div>' +
        (x.note ? '<div class="insp-note">' + esc(x.note) + '</div>' : '') +
        '<div class="insp-foot">' +
          (ui.inspFilter === "all"
            ? INSP_STATUS.map(([k, label]) => '<button class="status-chip ' + (status === k ? k : "") + '" data-action="insp-status" data-id="' + x.id + '" data-status="' + k + '">' + label + '</button>').join("")
            : '<span class="insp-status-badge ' + status + '">' + inspStatusName(status) + '</span>') +
          '<div class="spacer"></div>' +
          '<button class="icon-btn" data-action="edit-insp" data-id="' + x.id + '" title="编辑">' + editSvg() + '</button>' +
          '<button class="icon-btn danger" data-action="delete-insp" data-id="' + x.id + '" title="删除">' + trashSvg() + '</button>' +
        '</div></div>';
    });
    el.innerHTML = h;
  }

  /* ---------- View: Retro ---------- */
  function renderRetro(el) {
    let h = '<div class="toolbar"><div class="segmented">' +
      '<button class="' + (ui.retroPeriod === "week" ? "active" : "") + '" data-action="retro-period" data-period="week">每周复盘</button>' +
      '<button class="' + (ui.retroPeriod === "month" ? "active" : "") + '" data-action="retro-period" data-period="month">每月复盘</button>' +
      '</div><div class="spacer"></div><button class="btn btn-sm btn-primary" data-action="add-retro">+ 写复盘</button></div>';

    // 自动汇总本期数据
    const now = new Date();
    let start;
    if (ui.retroPeriod === "week") {
      const off = (now.getDay() + 6) % 7;
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - off);
    } else {
      start = new Date(now.getFullYear(), now.getMonth(), 1);
    }
    const startStr = toDateStr(start), endStr = todayStr();
    let checkins = 0, insights = 0, todosDone = 0, reviews = 0, journals = 0;
    state.habits.forEach(hb => Object.keys(state.checkins[hb.id] || {}).forEach(d => { if (d >= startStr && d <= endStr) checkins++; }));
    insights = state.insights.filter(x => x.date >= startStr && x.date <= endStr).length;
    todosDone = state.todos.filter(t => t.done && t.date >= startStr && t.date <= endStr).length;
    Object.keys(state.reviewLog).forEach(d => { if (d >= startStr && d <= endStr) reviews += state.reviewLog[d].total || 0; });
    journals = state.journalLogs.filter(x => x.date >= startStr && x.date <= endStr).length;
    h += '<div class="stat-grid" style="grid-template-columns:repeat(5,1fr)">' +
      '<div class="card stat-card"><div class="stat-label">打卡次数</div><div class="stat-value" style="font-size:22px">' + checkins + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">新增见解</div><div class="stat-value" style="font-size:22px">' + insights + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">完成待办</div><div class="stat-value" style="font-size:22px">' + todosDone + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">复习次数</div><div class="stat-value" style="font-size:22px">' + reviews + '</div></div>' +
      '<div class="card stat-card"><div class="stat-label">身心记录</div><div class="stat-value" style="font-size:22px">' + journals + '</div></div>' +
      '</div>';

    const list = state.retros.filter(r => r.periodType === ui.retroPeriod).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!list.length) return el.innerHTML = h + '<div class="card empty-state"><div class="empty-icon">✍</div><p>还没有' + (ui.retroPeriod === "week" ? "周" : "月") + '复盘，点「+ 写复盘」回顾一下这段时间的收获、不足与下步计划</p></div>';
    list.forEach(r => {
      h += '<div class="card retro-card"><div class="retro-head"><span class="retro-period">' + esc(r.label) + '</span>' +
        '<div class="spacer"></div><button class="icon-btn" data-action="edit-retro" data-id="' + r.id + '" title="编辑">' + editSvg() + '</button>' +
        '<button class="icon-btn danger" data-action="delete-retro" data-id="' + r.id + '" title="删除">' + trashSvg() + '</button></div>' +
        (r.good ? '<div class="retro-block"><div class="lbl">做得好的 / 收获</div><div class="txt">' + esc(r.good) + '</div></div>' : '') +
        (r.improve ? '<div class="retro-block"><div class="lbl">不足 / 待改进</div><div class="txt">' + esc(r.improve) + '</div></div>' : '') +
        (r.next ? '<div class="retro-block" style="margin-bottom:0"><div class="lbl">下阶段计划</div><div class="txt">' + esc(r.next) + '</div></div>' : '') +
        '</div>';
    });
    el.innerHTML = h;
  }

  /* ---------- View: Review (复习回顾) ---------- */
  function renderReview(el) {
    const s = reviewStats();
    let h = '<div class="review-hero">' +
      '<div class="card stat-card accent"><div class="stat-label">共复习</div><div class="stat-value">' + s.total + '<small>次</small></div></div>' +
      '<div class="card stat-card success"><div class="stat-label">记住了</div><div class="stat-value">' + s.remember + '<small>次</small></div></div>' +
      '<div class="card stat-card"><div class="stat-label" style="color:#a87622">模糊</div><div class="stat-value" style="color:#a87622">' + s.fuzzy + '<small>次</small></div></div>' +
      '<div class="card stat-card"><div class="stat-label" style="color:var(--danger)">忘了</div><div class="stat-value" style="color:var(--danger)">' + s.forgot + '<small>次</small></div></div>' +
      '<div class="card stat-card"><div class="stat-label">坚持回顾</div><div class="stat-value">' + s.days + '<small>天</small></div><div class="stat-trend">当前连续 ' + s.streak + ' 天</div></div>' +
      '</div>';

    h += '<div class="toolbar"><div class="segmented">' +
      '<button class="' + (ui.reviewTab === "session" ? "active" : "") + '" data-action="review-tab" data-tab="session">今日复习</button>' +
      '<button class="' + (ui.reviewTab === "pool" ? "active" : "") + '" data-action="review-tab" data-tab="pool">复习池 (' + s.poolSize + ')</button>' +
      '</div><div class="spacer"></div>' +
      '<button class="btn btn-sm btn-primary" data-action="add-pool-item">+ 手动加入知识点</button></div>';
    h += '<div class="field-hint" style="margin:-4px 0 12px">每天会自动从 Insight 见解与每日新闻中生成 3–5 条轻量提问，和手动加入的知识点一起按艾宾浩斯曲线复习。</div>';

    if (ui.reviewTab === "session") h += renderReviewSession();
    else h += renderReviewPool();
    el.innerHTML = h;
  }

  function renderReviewSession() {
    if (!ui.reviewQueue) {
      const due = dueReviewItems();
      ui.reviewQueue = due.slice(0, 5).map(p => p.id); // 每天轻度复习 3-5 个
      ui.reviewIdx = 0;
      ui.reviewResult = null;
    }
    if (!ui.reviewQueue.length) {
      return '<div class="card review-done"><div class="big">🌿</div>' +
        '<div style="font-size:16px;font-weight:650;margin-top:8px">今天没有到期的复习</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:6px">' +
        (state.reviewPool.length ? "按艾宾浩斯曲线，下次到期：" + esc(minDueDate()) + "。也可以去「复习池」提前复习。" : "往 Insight 知识库或每日新闻里记点内容，明天就会自动生成轻量提问；也可以手动加入知识点。") +
        '</div></div>';
    }
    if (ui.reviewIdx >= ui.reviewQueue.length) {
      return '<div class="card review-done"><div class="big">✨</div>' +
        '<div style="font-size:16px;font-weight:650;margin-top:8px">今日复习完成，共 ' + ui.reviewQueue.length + ' 条</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:6px">明天再来，按遗忘曲线巩固会更牢固</div>' +
        '<button class="btn btn-primary btn-sm" style="margin-top:16px" data-action="review-restart">再复习一轮</button></div>';
    }
    const item = state.reviewPool.find(p => p.id === ui.reviewQueue[ui.reviewIdx]);
    if (!item) { ui.reviewIdx++; return renderReviewSession(); }
    let h = '<div class="card review-session">' +
      '<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text-muted)">' +
        '<span>第 ' + (ui.reviewIdx + 1) + ' / ' + ui.reviewQueue.length + ' 条</span>' +
        '<span>·</span><span>' + sourceLabel(item) + '</span>' +
        '<span>·</span><span>第 ' + ((item.box || 0) + 1) + ' 阶复习</span></div>' +
      '<div class="review-q-label">' + ((item.sourceType || "").startsWith("auto-") ? '轻量提问 · 先自己想一想' : '回忆一下这个知识点') + '</div>' +
      '<div class="review-q">' + esc(item.title) + '</div>' +
      '<div class="review-answer">' + esc(item.content || "（要点见原文）") + '</div>';

    if (!ui.reviewResult) {
      h += '<div class="review-q-label" style="margin-top:20px">刚才不看答案，你记得怎么样？</div>' +
        '<div class="review-btns">' +
          '<button class="review-grade remember" data-action="review-grade" data-grade="remember">✓ 记住了</button>' +
          '<button class="review-grade fuzzy" data-action="review-grade" data-grade="fuzzy">~ 模糊</button>' +
          '<button class="review-grade forgot" data-action="review-grade" data-grade="forgot">✕ 忘了</button>' +
        '</div>';
    } else {
      const g = ui.reviewResult;
      h += '<div class="review-feedback"><div class="lbl">评价与优化建议 · ' + gradeLabel(g.grade) + '</div>' +
        '<div style="margin-top:6px">' + esc(g.feedback) + '</div>' +
        '<div style="font-size:11px;color:var(--text-muted);margin-top:8px">下次复习：' + esc(item.due) + '</div></div>' +
        '<div style="margin-top:16px;display:flex;justify-content:flex-end">' +
          '<button class="btn btn-primary" data-action="review-next">' + (ui.reviewIdx + 1 >= ui.reviewQueue.length ? "完成本轮" : "下一条 ›") + '</button>' +
        '</div>';
    }
    h += '</div>';
    return h;
  }

  function renderReviewPool() {
    let h = '<div class="card panel"><div class="panel-title">复习池 <span class="sub">按艾宾浩斯曲线安排 · 到期自动进入今日复习</span></div>';
    if (!state.reviewPool.length) return h + '<div style="font-size:12.5px;color:var(--text-muted);padding:10px 0">复习池还是空的。每天会自动生成轻量提问，也可以在 Insight 见解或每日新闻里点「加入复习」，或点上方「+ 手动加入知识点」。</div></div>';
    const list = state.reviewPool.slice().sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    list.forEach(p => {
      const due = !p.due || p.due <= todayStr();
      const auto = (p.sourceType || "").startsWith("auto-");
      h += '<div class="pool-item"><span class="dot" style="width:8px;height:8px;border-radius:50%;background:' + (due ? "var(--accent)" : "var(--border-strong)") + '"></span>' +
        '<span class="t">' + esc(p.title) + (auto ? ' <span class="pool-auto-tag">每日提问</span>' : '') + '</span>' +
        '<span class="meta">第 ' + ((p.box || 0) + 1) + ' 阶 · ' + (due ? "待复习" : "下次 " + esc(p.due)) + '</span>' +
        '<button class="icon-btn danger" data-action="delete-pool-item" data-id="' + p.id + '" title="移出复习池">' + trashSvg(true) + '</button></div>';
    });
    h += '</div>';
    return h;
  }
  function minDueDate() {
    const futures = state.reviewPool.map(p => p.due).filter(d => d && d > todayStr()).sort();
    return futures.length ? futures[0] : "—";
  }

  /* ---------- View: Settings ---------- */
  const SQL_SETUP =
    "create table if not exists public.workbench_state (\n" +
    "  space_code text primary key,\n" +
    "  data jsonb not null default '{}'::jsonb,\n" +
    "  updated_at timestamptz not null default now()\n" +
    ");\n" +
    "grant select, insert, update on public.workbench_state to anon, authenticated;\n" +
    "alter table public.workbench_state enable row level security;\n" +
    "drop policy if exists anon_read on public.workbench_state;\n" +
    "drop policy if exists anon_insert on public.workbench_state;\n" +
    "drop policy if exists anon_update on public.workbench_state;\n" +
    "create policy anon_read on public.workbench_state for select to anon using (true);\n" +
    "create policy anon_insert on public.workbench_state for insert to anon with check (true);\n" +
    "create policy anon_update on public.workbench_state for update to anon using (true) with check (true);";

  function renderSettings(el) {
    setHeader("设置与同步", "让手机和电脑共享同一份历史数据");
    const lastOk = lastSyncOkAt();
    const lastOkStr = lastOk ? new Date(lastOk).toLocaleString("zh-CN", { hour12: false }) : "尚未成功同步过";
    const pending = localHasPending();
    const statusText = !syncEnabled() ? "当前仅保存在这台设备的浏览器里，尚未开启云端同步。"
      : syncStatus === "error" ? "同步出错：" + esc(syncMessage) + "（本设备数据已安全保留，不会覆盖云端；点「立即同步」可重试）"
      : syncStatus === "synced" ? providerName() + " 同步正常。上次成功同步：" + lastOkStr + (pending ? " · 本机有改动待推送，正在同步…" : "")
      : providerName() + " 已配置，等待同步…（上次成功同步：" + lastOkStr + "）";

    let h = '<div class="settings-single">';
    // 同步配置（国内 Gitee 私有仓库免 VPN / 海外 Supabase 可回退）
    h += '<div class="card settings-card">' +
      '<h3>云端同步配置</h3>' +
      '<div class="desc">改动后自动同步，无需手动点。推荐使用「国内云（Gitee 私有仓库）」，国内网络直连、不用挂 VPN，数据只存在你自己的私有仓库里；手机和电脑填同一套配置即可共享数据。</div>' +
      '<div class="status-box"><span class="sync-dot ' + (syncEnabled() ? (syncStatus === "synced" ? "synced" : syncStatus === "error" ? "error" : "syncing") : "") + '"></span><span>' + statusText + '</span></div>' +
      '<div class="backend-switch" style="display:flex;gap:8px;margin:10px 0 6px;flex-wrap:wrap">' +
        '<button type="button" class="backend-opt ' + ((ui.syncBackendView || "gt") === "gt" ? "active" : "") + '" data-action="switch-view" data-view="gt">国内云 · Gitee 私有仓库（推荐·免 VPN）</button>' +
        '<button type="button" class="backend-opt ' + (ui.syncBackendView === "sb" ? "active" : "") + '" data-action="switch-view" data-view="sb">海外云 · Supabase</button>' +
      '</div>';

    // 默认始终展示 Gitee 国内云表单：手机/电脑首次打开设置页即可直接填写，不会被 Supabase 报错误导
    const view = ui.syncBackendView || "gt";
    if (view === "gt") {
      h += '<form id="gtForm">' +
        '<div class="field"><label>Gitee 用户名 / 组织（仓库所有者）</label><input class="input" name="giteeOwner" placeholder="例如：duxuena" value="' + esc(config.giteeOwner) + '" required />' +
        '<div class="field-hint">打开你的 Gitee 私有仓库，网址 gitee.com/用户名/仓库名 中的「用户名」。</div></div>' +
        '<div class="field"><label>仓库名</label><input class="input" name="giteeRepo" placeholder="例如：serena-workbench-data" value="' + esc(config.giteeRepo) + '" required />' +
        '<div class="field-hint">建议新建一个<b>私有</b>仓库专门存放同步数据，仓库名随意。</div></div>' +
        '<div class="field"><label>私人令牌（access_token）</label><input class="input" name="giteeToken" type="password" placeholder="Gitee 设置 → 私人令牌 里生成" value="' + esc(config.giteeToken) + '" required />' +
        '<div class="field-hint">生成时只需勾选 <b>repo</b> 权限。此令牌只保存在本机浏览器，用于读写你自己的私有仓库，请勿泄露给他人。</div></div>' +
        '<div class="field"><label>分支名 &amp; 文件路径（一般无需填写）</label>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<input class="input" name="giteeBranch" placeholder="分支：master" value="' + esc(config.giteeBranch === DEFAULT_GITEE_BRANCH ? "" : config.giteeBranch) + '" style="flex:1;min-width:120px" />' +
          '<input class="input" name="giteePath" placeholder="路径：data/state.json" value="' + esc(config.giteePath === "data/state.json" ? "" : config.giteePath) + '" style="flex:1;min-width:160px" />' +
        '</div>' +
        '<div class="field-hint">留空默认用 master 分支的 data/state.json。手机和电脑保持一致即可。</div></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="submit" class="btn btn-primary">' + (isGitee() ? "保存并连接" : "切换到国内云并迁移数据") + '</button>' +
          '<button type="button" class="btn" data-action="sync-now">立即同步</button>' +
        '</div>' +
      '</form>' +
      '<div class="notice">切换时采用<b>并集合并</b>：把本机（含手机端尚未同步的新增）、Supabase 云端、Gitee 云端三方数据按条目合并，<b>谁也不覆盖谁、一份不丢</b>，绝不会把手机上的新记录冲掉。合并后写入你的 Gitee 私有仓库，之后手机/电脑填同一套用户名、仓库名、私人令牌，即可免 VPN 自动同步。以后无论换手机、重装还是换电脑，只要填这套信息就能找回全部数据。</div>' +
      '<details class="sql-details"><summary>首次使用：如何开通 Gitee 私有仓库并生成令牌</summary>' +
      '<div class="lc-guide">' +
        '<div>1. 打开 <b>gitee.com</b> 注册账号（手机号即可，免费，国内直连无需 VPN）。</div>' +
        '<div>2. 点右上角「+」→ <b>新建仓库</b> → 仓库名随意（如 serena-workbench-data），务必勾选 <b>私有</b>，点创建。</div>' +
        '<div>3. 右上角头像 → <b>设置</b> → <b>私人令牌</b> → <b>生成新令牌</b> → 只需勾选 <b>repo（仓库读写）</b> 权限 → 提交后<b>立刻复制</b>那串令牌（只显示一次，丢了需重新生成）。</div>' +
        '<div>4. 把 <b>用户名</b>（gitee.com/用户名/仓库名 里的用户名）、<b>仓库名</b>、<b>私人令牌</b> 填到上面表单，点「切换到国内云并迁移数据」即可，老数据自动搬过来。</div>' +
        '<div>5. 手机端打开同一网址 →「设置与同步」→ 填完全相同的三项，即刻共享数据。</div>' +
        '<div class="lc-guide-tip">Gitee 私有仓库永久免费、数据只你自己可见，国内访问稳定、长期可用（不像部分云服务商会停服）。私人令牌相当于这间仓库的钥匙，请只填在自己的设备上，不要发给别人；若不慎泄露，可在 Gitee 私人令牌页删除并重新生成。</div>' +
      '</div></details>' +
      (isGitee() ? '<div style="margin-top:8px"><button class="btn btn-sm" data-action="switch-back-sb">切回 Supabase（保留数据）</button></div>' : '');
    } else {
      h += '<form id="syncForm">' +
        '<div class="field"><label>Project URL</label><input class="input" name="url" placeholder="https://xxxx.supabase.co" value="' + esc(config.url) + '" required /></div>' +
        '<div class="field"><label>Publishable Key（原 anon public Key）</label><input class="input" name="key" placeholder="sb_publishable_..." value="' + esc(config.key) + '" required /></div>' +
        '<div class="field"><label>空间码（自定义，用来区分你的数据空间）</label><input class="input" name="space" placeholder="例如：serena8863" value="' + esc(config.space) + '" required />' +
        '<div class="field-hint">手机和电脑填同一个空间码即可共享数据。建议设得不易被猜到，它相当于数据访问口令。</div></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="submit" class="btn btn-primary">保存并连接</button>' +
          '<button type="button" class="btn" data-action="sync-now">立即同步</button>' +
        '</div>' +
      '</form>' +
      '<div class="notice">Supabase 服务器在海外，国内直连可能不稳定。若经常同步失败，建议切到上面的「国内云（Gitee 私有仓库）」免 VPN 使用。</div>' +
      '<details class="sql-details"><summary>需要重新建表时展开 SQL</summary>' +
      '<div class="code-block" id="sqlBlock">' + esc(SQL_SETUP) + '</div>' +
      '<button class="btn btn-sm" data-action="copy-sql">复制 SQL</button>' +
      '</details>';
    }
    h += '</div>';

    // AI 复习点评已在后台预置并自动调用，设置页不再展示配置项、无需输入

    // 提醒设置
    const notifyState = typeof Notification === "undefined" ? "当前浏览器不支持系统通知"
      : Notification.permission === "granted" ? "系统通知已授权"
      : Notification.permission === "denied" ? "系统通知被拒绝，可在浏览器设置中开启"
      : "系统通知未授权（将使用应用内提醒）";
    h += '<div class="card settings-card">' +
      '<h3>日常提醒</h3>' +
      '<div class="desc">重要日子当天上午 8 点、倒计时 1 天 / 3 天时提醒；每天晚上 10 点提醒记录心情；每天早上 6 点后第一次打开提醒记录昨晚睡眠（6 点前打开不提示）。需保持页面打开（或添加到主屏幕）才能按时弹出；开启系统通知后可在后台收到提醒。</div>' +
      '<div class="status-box"><span class="sync-dot ' + (state.remindEnabled ? "synced" : "") + '"></span><span>' + (state.remindEnabled ? "提醒已开启" : "提醒已关闭") + ' · ' + notifyState + '</span></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn btn-sm ' + (state.remindEnabled ? "btn-primary" : "") + '" data-action="toggle-remind">' + (state.remindEnabled ? "关闭提醒" : "开启提醒") + '</button>' +
        '<button class="btn btn-sm" data-action="ask-notify">开启系统通知权限</button>' +
      '</div></div>';

    // 数据备份
    h += '<div class="card settings-card">' +
      '<h3>数据备份与迁移</h3>' +
      '<div class="desc">可以导出一份 JSON 备份，或在必要时导入恢复。</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn" data-action="export-data">导出备份 (.json)</button>' +
        '<button class="btn" data-action="import-data">导入备份</button>' +
        '<button class="btn btn-danger" data-action="clear-data">清空本设备数据</button>' +
      '</div>' +
      '</div>';

    // 版本与更新：让用户可直接确认手机 App 是否为最新版，并手动强制更新
    h += '<div class="card settings-card">' +
      '<h3>应用版本与更新</h3>' +
      '<div class="desc">当前版本：<b>20270102s34</b>。若手机主屏幕 App 仍显示旧界面，点「立即检查更新」即可强制刷新到最新版；你的本地记录会完整保留，不会丢失。</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn btn-sm" data-action="check-update">立即检查更新</button>' +
      '</div>' +
      '</div>';
    h += '</div>';

    el.innerHTML = h;
  }

  /* ---------- Icons ---------- */
  function checkSvg() {
    return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
  }
  function trashSvg(small) {
    const s = small ? 13 : 15;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
  }
  function linkSvg() {
    return '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  }
  function editSvg(small) {
    const s = small ? 13 : 15;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>';
  }
  function reviewSvg() {
    return '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>';
  }

  /* ---------- Dialogs ---------- */
  function todoDialog(existing, presetDate) {
    const t = existing || { title: "", date: "", startDate: presetDate || todayStr(), priority: "P2" };
    const cur = todoPriority(t);
    const prioOpts = PRIORITY_LEVELS.map(p =>
      '<button type="button" class="prio-opt prio-' + p + (p === cur ? " active" : "") + '" data-action="pick-priority" data-priority="' + p + '">' +
        '<b>' + p + '</b><small>' + PRIORITY_META[p].label + '</small></button>'
    ).join("");
    const startVal = todoStart(t);
    // 新建时截止日期默认与开始日一致；编辑已有待办时保留原截止日期不动
    const defaultDue = existing ? (t.date || "") : startVal;
    const body =
      '<div class="field"><label>事项内容</label><input class="input" id="dlgTitle" value="' + esc(t.title) + '" placeholder="要做什么？" /></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="field"><label>从哪天开始（归属日）</label><input class="input" type="date" id="dlgStartDate" value="' + esc(startVal) + '" /></div>' +
        '<div class="field"><label>截止日期（默认同开始日，可修改）</label><input class="input" type="date" id="dlgDate" value="' + esc(defaultDue) + '" /></div>' +
      '</div>' +
      '<div class="field-hint" style="margin:-6px 0 12px">截止日期默认与开始日相同，如需多天完成可手动延后；从开始日到截止日每一天都会显示这条待办，并展示进度圆环，直到完成。</div>' +
      '<div class="field"><label>优先级（P0 最高，由高到低排序）</label>' +
        '<input type="hidden" id="dlgPriority" value="' + cur + '" />' +
        '<div class="prio-picker">' + prioOpts + '</div></div>';
    openModal(existing ? "编辑待办" : "新建待办", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-todo-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
    // 改动开始日期时，若截止日期仍等于旧开始日（用户未手动改过截止日），则自动跟随
    const sInp = document.getElementById("dlgStartDate");
    const dInp = document.getElementById("dlgDate");
    if (sInp && dInp) {
      let lastStart = startVal;
      let dueTouched = false;
      dInp.addEventListener("input", () => { dueTouched = true; });
      sInp.addEventListener("change", () => {
        const s = sInp.value;
        if (!s) return;
        if (!dueTouched || dInp.value === lastStart || !dInp.value) dInp.value = s;
        lastStart = s;
      });
    }
  }

  function habitDialog(existing, presetGroup) {
    const defaultGroup = existing ? (existing.group || "学习") : (presetGroup || "学习");
    const groupOpts = habitGroups().map(g => '<option value="' + esc(g) + '" ' + (g === defaultGroup ? "selected" : "") + '>' + esc(g) + '</option>').join("");
    const body =
      '<div class="field"><label>所属类别</label><div style="display:flex;gap:8px;align-items:center">' +
        '<select class="select" id="dlgHabitGroup">' + groupOpts + '</select>' +
        '<input class="input" id="dlgHabitGroupNew" placeholder="或输入新类别" style="max-width:150px" />' +
      '</div></div>' +
      '<div class="field"><label>二级项目名称</label><input class="input" id="dlgHabitName" value="' + esc(existing ? existing.name : "") + '" placeholder="例如：瑜伽、普拉提、爵士舞…" /></div>' +
      (existing ? "" : '<div class="field"><label>颜色</label><div style="display:flex;gap:8px">' +
        HABIT_COLORS.map((c, i) => '<button type="button" class="habit-color-pick" data-color="' + c + '" style="width:24px;height:24px;border-radius:50%;border:2px solid ' + (i === 0 ? "var(--text)" : "transparent") + ';background:' + c + '"></button>').join("") +
        '</div></div>');
    openModal(existing ? "编辑打卡项目" : "新增打卡项目", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-habit-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
    const saveBtn = document.querySelector('[data-action="save-habit-dialog"]');
    if (saveBtn) saveBtn.dataset.color = existing ? existing.color : HABIT_COLORS[0];
    document.querySelectorAll(".habit-color-pick").forEach(b => {
      b.onclick = () => {
        document.querySelectorAll(".habit-color-pick").forEach(x => x.style.borderColor = "transparent");
        b.style.borderColor = "var(--text)";
        if (saveBtn) saveBtn.dataset.color = b.dataset.color;
      };
    });
  }

  function catDialog() {
    openModal("新增 Insight 类别",
      '<div class="field"><label>类别名称</label><input class="input" id="dlgCatName" placeholder="例如：韩语语法、英语表达、经济新闻…" /></div>',
      '<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-cat-dialog">添加</button>');
  }

  function catRenameDialog(c) {
    if (!c) return;
    openModal("重命名类别",
      '<div class="field"><label>类别名称</label><input class="input" id="dlgCatName" value="' + esc(c.name) + '" /></div>',
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-cat-rename" data-id="' + c.id + '">保存</button>');
  }

  function insightDialog(existing) {
    const i = existing || { title: "", content: "", source: "", cluster: "", categoryId: (ui.activeCat !== "all" ? ui.activeCat : (state.insightCategories[0] || {}).id || ""), date: todayStr() };
    const opts = state.insightCategories.map(c => '<option value="' + c.id + '" ' + (c.id === i.categoryId ? "selected" : "") + '>' + esc(c.name) + '</option>').join("");
    // 该类别下已有的聚类，供快捷选择
    const clusters = Array.from(new Set(
      state.insights.filter(x => x.categoryId === i.categoryId)
        .map(x => (x.cluster || "").trim()).filter(Boolean)
    )).sort((a, b) => a.localeCompare(b, "zh"));
    const clusterList = clusters.length
      ? '<datalist id="clusterOptions">' + clusters.map(cl => '<option value="' + esc(cl) + '"></option>').join("") + '</datalist>'
      : '';
    const body =
      '<div class="field"><label>类别</label><select class="select" id="dlgInsightCat">' + opts + '</select></div>' +
      '<div class="field"><label>聚类 / 子分类 <span style="font-weight:400;color:var(--text-muted)">（可选，用于在该类别下再细分）</span></label>' +
        '<input class="input" id="dlgInsightCluster" list="clusterOptions" value="' + esc(i.cluster || "") + '" placeholder="例如：助词、虚拟语气、宏观政策…" autocomplete="off" />' + clusterList + '</div>' +
      '<div class="field"><label>标题 / 一句话概括</label><input class="input" id="dlgInsightTitle" value="' + esc(i.title) + '" placeholder="今天学到了什么？" /></div>' +
      '<div class="field"><label>详细见解</label><textarea class="textarea" id="dlgInsightContent" placeholder="把要点、例句、想法记下来…">' + esc(i.content) + '</textarea></div>' +
      '<div class="field"><label>记录出处 <span style="font-weight:400;color:var(--text-muted)">（可选，书名 / 文章 / 课程 / 网址）</span></label>' +
        '<input class="input" id="dlgInsightSource" value="' + esc(i.source || "") + '" placeholder="例如：某某教材 P32、某篇推送、https://…" /></div>' +
      '<div class="field"><label>日期</label><input class="input" type="date" id="dlgInsightDate" value="' + esc(i.date || todayStr()) + '" /></div>';
    openModal(existing ? "编辑见解" : "记录一条见解", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-insight-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
  }

  function journalDialog(existing) {
    const j = existing || { date: todayStr(), illness: "", period: false, sleepHours: "", sleepQuality: "", mood: "", note: "" };
    const sleepOpts = '<option value="">未记录</option>' + ["很好", "一般", "较差", "失眠"].map(x =>
      '<option value="' + x + '" ' + (j.sleepQuality === x ? "selected" : "") + '>' + x + '</option>').join("");
    const body =
      '<div class="mood-picker-head">选取当下感受</div>' +
      moodSliderBlock(j.mood || "ok", "dlgJ") +
      '<button type="button" class="mood-clear-btn" data-action="clear-mood">清除心情（不记录）</button>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px">' +
        '<div class="field"><label>日期</label><input class="input" type="date" id="dlgJDate" value="' + esc(j.date || todayStr()) + '" /></div>' +
        '<div class="field"><label>睡眠时长（小时）</label><input class="input" id="dlgJSleepH" type="number" step="0.5" min="0" max="24" value="' + esc(j.sleepHours || "") + '" placeholder="如 7.5" /></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="field"><label>睡眠质量</label><select class="select" id="dlgJSleepQ">' + sleepOpts + '</select></div>' +
        '<div class="field"><label>生病 / 不适</label><input class="input" id="dlgJIllness" value="' + esc(j.illness || "") + '" placeholder="如感冒、头痛" /></div>' +
      '</div>' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin-bottom:14px"><input type="checkbox" id="dlgJPeriod" ' + (j.period ? "checked" : "") + ' /> 今天处于生理期</label>' +
      '<div class="field"><label>备注</label><textarea class="textarea" id="dlgJNote" placeholder="今天发生过什么、身体感受…">' + esc(j.note || "") + '</textarea></div>';
    openModal(existing ? "编辑身心记录" : "记录今日状态", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-journal-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
    bindMoodSlider("dlgJ");
  }

  function periodDialog() {
    const today = todayStr();
    const defEnd = addDays(today, 4);
    openModal("记录经期",
      '<div class="field"><label>开始日期</label><input class="input" type="date" id="dlgPeriodStart" value="' + today + '" /></div>' +
      '<div class="field"><label>结束日期 <span style="font-weight:400;color:var(--text-muted)">（默认开始日期 + 4 天，可手动修改；还没结束可留空）</span></label><input class="input" type="date" id="dlgPeriodEnd" value="' + defEnd + '" /></div>',
      '<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-period-dialog">保存</button>');
    // 修改开始日期时，若结束日期仍是旧的「开始+4天」默认值，则自动顺延；用户手动改过则保留
    const sInp = document.getElementById("dlgPeriodStart");
    const eInp = document.getElementById("dlgPeriodEnd");
    if (sInp && eInp) {
      let lastStart = today;
      let endTouched = false;
      eInp.addEventListener("input", () => { endTouched = true; });
      sInp.addEventListener("change", () => {
        const s = sInp.value;
        if (!s) return;
        if (!endTouched || eInp.value === addDays(lastStart, 4) || !eInp.value) eInp.value = addDays(s, 4);
        lastStart = s;
      });
    }
  }

  function periodConfigDialog() {
    const c = state.periodConfig;
    openModal("周期设置",
      '<div class="field"><label>平均周期长度（天）</label><input class="input" type="number" min="15" max="60" id="dlgCycleLen" value="' + c.cycleLen + '" /></div>' +
      '<div class="field"><label>经期天数</label><input class="input" type="number" min="1" max="15" id="dlgPeriodLen" value="' + c.periodLen + '" /></div>' +
      '<div class="field-hint">记录 2 次以上经期后，会自动按实际间隔估算周期长度；这里设置的是初始/兜底值。</div>',
      '<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-period-config">保存</button>');
  }

  function milestoneDialog(existing) {
    const m = existing || { title: "", date: todayStr(), image: "" };
    const body =
      '<div class="field"><label>名称</label><input class="input" id="dlgMsTitle" value="' + esc(m.title) + '" placeholder="例如：生日、纪念日、考试、目标日…" /></div>' +
      '<div class="field"><label>日期</label><input class="input" type="date" id="dlgMsDate" value="' + esc(m.date || todayStr()) + '" /></div>' +
      '<div class="field"><label>背景图片 <span style="font-weight:400;color:var(--text-muted)">（可选，做成方形纪念卡）</span></label>' +
        '<input type="file" id="dlgMsImage" accept="image/*" style="font-size:12px" />' +
        '<div class="ms-img-preview" id="dlgMsPreview">' +
          (m.image ? '<img src="' + esc(m.image) + '" alt="背景预览" /><button type="button" class="ms-img-remove" id="dlgMsRemove">移除图片</button>' : '') +
        '</div>' +
        '<input type="hidden" id="dlgMsImageData" value="' + esc(m.image || "") + '" />' +
        '<input type="hidden" id="dlgMsAccent" value="' + esc(m.accent || "") + '" />' +
      '</div>';
    openModal(existing ? "编辑重要日子" : "添加重要日子", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-milestone-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
    const fileInp = document.getElementById("dlgMsImage");
    const dataInp = document.getElementById("dlgMsImageData");
    const accentInp = document.getElementById("dlgMsAccent");
    const preview = document.getElementById("dlgMsPreview");
    if (fileInp) fileInp.onchange = () => {
      const f = fileInp.files && fileInp.files[0];
      if (!f) return;
      compressImage(f, 640, 0.78, (dataUrl) => {
        dataInp.value = dataUrl;
        accentInp.value = "";
        preview.innerHTML = '<img src="' + dataUrl + '" alt="背景预览" /><button type="button" class="ms-img-remove" id="dlgMsRemove">移除图片</button>';
        bindRemove();
        dominantAccent(dataUrl, color => { accentInp.value = color || ""; });
      });
    };
    function bindRemove() {
      const rm = document.getElementById("dlgMsRemove");
      if (rm) rm.onclick = () => { dataInp.value = ""; accentInp.value = ""; preview.innerHTML = ""; fileInp.value = ""; };
    }
    bindRemove();
  }
  function compressImage(file, maxSide, quality, cb) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        w = Math.round(w * scale); h = Math.round(h * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        cb(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => cb("");
      img.src = reader.result;
    };
    reader.onerror = () => cb("");
    reader.readAsDataURL(file);
  }

  // 从图片 dataUrl 提取主色调，返回适合在深色遮罩上显示的高亮 HSL 色
  const imageAccentCache = {};
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (max === g) h = ((b - r) / d + 2);
      else h = ((r - g) / d + 4);
      h *= 60;
    }
    return [h, s, l];
  }
  function dominantAccent(dataUrl, cb) {
    if (!dataUrl) { cb(""); return; }
    if (imageAccentCache[dataUrl]) { cb(imageAccentCache[dataUrl]); return; }
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 24; c.height = 24;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 128) continue;
          // 跳过接近纯黑/纯白的像素，让主色更能代表画面
          const mx = Math.max(data[i], data[i + 1], data[i + 2]);
          const mn = Math.min(data[i], data[i + 1], data[i + 2]);
          if (mx < 25 || mn > 235) continue;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
        }
        if (!n) { cb(""); return; }
        const [h, s, l] = rgbToHsl(r / n, g / n, b / n);
        // 提亮 + 保证饱和度，使数字在深色遮罩上清晰且与背景色系一致
        const out = "hsl(" + Math.round(h) + ", " + Math.round(Math.max(48, Math.min(85, s * 100))) + "%, " + Math.round(Math.max(72, Math.min(84, l * 100 + 18))) + "%)";
        imageAccentCache[dataUrl] = out;
        cb(out);
      } catch (e) { cb(""); }
    };
    img.onerror = () => cb("");
    img.src = dataUrl;
  }

  function newsDialog(existing) {
    const n = existing || { date: todayStr(), direction: "经济", title: "", summary: "", analysis: "", source: "", sourceUrl: "" };
    const dirOpts = NEWS_DIRS.map(d => '<option value="' + d + '" ' + (n.direction === d ? "selected" : "") + '>' + d + '</option>').join("");
    const body =
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="field"><label>方向</label><select class="select" id="dlgNewsDir">' + dirOpts + '</select></div>' +
        '<div class="field"><label>日期</label><input class="input" type="date" id="dlgNewsDate" value="' + esc(n.date || todayStr()) + '" /></div>' +
      '</div>' +
      '<div class="field"><label>新闻标题</label><input class="input" id="dlgNewsTitle" value="' + esc(n.title || "") + '" placeholder="这条新闻讲了什么？" /></div>' +
      '<div class="field"><label>内容摘要</label><textarea class="textarea" id="dlgNewsSummary" style="min-height:75px" placeholder="事实要点…">' + esc(n.summary || "") + '</textarea></div>' +
      '<div class="field"><label>专业判断与解读</label><textarea class="textarea" id="dlgNewsAnalysis" style="min-height:90px" placeholder="影响、看法、值得关注的点…">' + esc(n.analysis || "") + '</textarea></div>' +
      '<div class="field"><label>来源说明 <span style="font-weight:400;color:var(--text-muted)">（写明来源或「整合自 xx」）</span></label><input class="input" id="dlgNewsSource" value="' + esc(n.source || "") + '" placeholder="例如：整合自财联社、Reuters" /></div>' +
      '<div class="field"><label>原文链接（可选）</label><input class="input" id="dlgNewsUrl" value="' + esc(n.sourceUrl || "") + '" placeholder="https://…" /></div>';
    openModal(existing ? "编辑新闻" : "手动添加新闻", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-news-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
  }

  function inspDialog(existing) {
    const x = existing || { type: "article", title: "", url: "", note: "", status: "want" };
    const typeOpts = INSP_TYPES.map(([k, label]) => '<option value="' + k + '" ' + (x.type === k ? "selected" : "") + '>' + label + '</option>').join("");
    const body =
      '<div class="field"><label>类型</label><select class="select" id="dlgInspType">' + typeOpts + '</select></div>' +
      '<div class="field"><label>标题</label><input class="input" id="dlgInspTitle" value="' + esc(x.title || "") + '" placeholder="书名 / 课程名 / 播客 / 文章标题…" /></div>' +
      '<div class="field"><label>链接</label><input class="input" id="dlgInspUrl" value="' + esc(x.url || "") + '" placeholder="https://…" /></div>' +
      '<div class="field"><label>备注 <span style="font-weight:400;color:var(--text-muted)">（可选，为什么想看）</span></label><textarea class="textarea" id="dlgInspNote" style="min-height:75px">' + esc(x.note || "") + '</textarea></div>';
    openModal(existing ? "编辑灵感" : "收集一条链接", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-insp-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
  }

  function retroDialog(existing) {
    const r = existing || { label: (ui.retroPeriod === "week" ? "本周复盘" : "本月复盘"), good: "", improve: "", next: "" };
    const body =
      '<div class="field"><label>标题 / 时间范围</label><input class="input" id="dlgRetroLabel" value="' + esc(r.label) + '" placeholder="例如：2026 年第 52 周" /></div>' +
      '<div class="field"><label>做得好的 / 收获</label><textarea class="textarea" id="dlgRetroGood" style="min-height:85px">' + esc(r.good || "") + '</textarea></div>' +
      '<div class="field"><label>不足 / 待改进</label><textarea class="textarea" id="dlgRetroImprove" style="min-height:85px">' + esc(r.improve || "") + '</textarea></div>' +
      '<div class="field"><label>下阶段计划</label><textarea class="textarea" id="dlgRetroNext" style="min-height:85px">' + esc(r.next || "") + '</textarea></div>';
    openModal(existing ? "编辑复盘" : "写一份复盘", body,
      '<button class="btn" data-action="close-modal">取消</button>' +
      '<button class="btn btn-primary" data-action="save-retro-dialog" data-id="' + (existing ? existing.id : "") + '">保存</button>');
  }

  function poolItemDialog() {
    openModal("手动加入复习知识点",
      '<div class="field"><label>知识点 / 问题</label><input class="input" id="dlgPoolTitle" placeholder="要记住什么？" /></div>' +
      '<div class="field"><label>要点 / 答案</label><textarea class="textarea" id="dlgPoolContent" style="min-height:85px" placeholder="复习时对照的答案或要点…">' + '' + '</textarea></div>',
      '<button class="btn" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-pool-dialog">加入复习池</button>');
  }

  function ruleFeedback(grade, item) {
    if (grade === "remember") return "记得牢，很好！按艾宾浩斯曲线，下次会在 " + EBB_INTERVALS[Math.min((item.box || 0) + 1, EBB_INTERVALS.length - 1)] + " 天后再出现，间隔会逐步拉长。";
    if (grade === "fuzzy") return "有点印象但不扎实，已把复习间隔缩短。建议用自己的话复述一遍「" + (item.title || "这个知识点") + "」，或补一个例子，下次会更快再复习到。";
    return "这次没想起来很正常，遗忘是记忆的一部分。已安排明天再来一次，建议先重读要点、把关键处抄一遍，多见面几次就熟了。";
  }

  async function aiFeedback(grade, item) {
    const fallback = ruleFeedback(grade, item);
    if (!aiEnabled()) return fallback;
    try {
      const prompt = "你是一位学习辅导老师。用户在进行间隔复习，刚复习完下面这个知识点，并自评「" + gradeLabel(grade) + "」。请用简洁温和的中文（2-3 句）给出针对性评价与一条具体可执行的优化建议，不要啰嗦。\n\n知识点：" + item.title + "\n要点：" + (item.content || "（无）") + "\n自评：" + gradeLabel(grade);
      const base = config.aiUrl || "https://api.deepseek.com/v1";
      const endpoint = /\/chat\/completions$/.test(base) ? base : base + "/chat/completions";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + config.aiKey },
        body: JSON.stringify({ model: config.aiModel || "deepseek-chat", messages: [{ role: "user", content: prompt }], temperature: 0.5 })
      });
      if (!res.ok) return fallback;
      const data = await res.json();
      const txt = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      return (typeof txt === "string" && txt.trim()) ? txt.trim() : fallback;
    } catch (e) {
      console.warn("AI 点评失败，使用基础建议", e);
      return fallback;
    }
  }

  // 配了 AI Key 时，基于 Insight / 新闻原文把自动提问润色成更具体、启发思考的「为什么 / 依据 / 观点」问题
  let aiPolishing = false;
  async function polishAutoQuestionsWithAI() {
    if (!aiEnabled() || aiPolishing) return;
    const today = todayStr();
    const targets = state.reviewPool.filter(p =>
      p.autoDate === today && (p.autoKey || "").startsWith("auto|") &&
      !p.aiPolished && !(p.history && p.history.length) && (p.content || p.originTitle));
    if (!targets.length) return;
    aiPolishing = true;
    const base = config.aiUrl || "https://api.deepseek.com/v1";
    const endpoint = /\/chat\/completions$/.test(base) ? base : base + "/chat/completions";
    for (const item of targets) {
      try {
        const kind = (item.sourceType === "auto-news") ? "财经/经济/科技新闻及其解读" : "个人学习笔记中的一条见解";
        const prompt =
          "你在帮一位注重独立思考的学习者把一条" + kind + "转成一道复习提问。\n" +
          "要求：\n" +
          "1. 紧扣下面的具体内容，点名其中的事实、结论、数据或判定，问「为什么」「依据是什么」「背后的逻辑/机制是什么」「这个观点如何推导」「说明了什么信号」这类能启发思考的问题；\n" +
          "2. 禁止空泛套话，如「核心要点是什么」「值得记住的判断是什么」「讲了什么」「怎么理解」；\n" +
          "3. 只输出一个问题本身，20–48 字，以「？」结尾，不要引号、编号或任何解释。\n\n" +
          "原标题：" + (item.originTitle || "") + "\n内容：" + (item.content || "");
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + config.aiKey },
          body: JSON.stringify({ model: config.aiModel || "deepseek-chat", messages: [{ role: "user", content: prompt }], temperature: 0.4 })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const txt = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        let q = typeof txt === "string" ? txt.trim().replace(/^["「『\s]+|["」』\s]+$/g, "") : "";
        if (q && q.length >= 10 && q.length <= 90 && /[？?]$/.test(q)) {
          item.title = q;
          item.aiPolished = true;
          markChanged();
          if (ui.view === "review") render();
        }
      } catch (e) { console.warn("AI 生成提问失败，保留本地提问", e); }
    }
    aiPolishing = false;
  }

  /* ---------- Event Delegation ---------- */
  document.addEventListener("click", async (e) => {
    // 点击时长浮层外部时自动收起悬浮选项
    const durActions = ["pick-duration", "habit-quick-check", "checkin-duration", "clear-checkin"];
    const clickedAction = e.target.closest("[data-action]");
    if (Object.keys(ui.pickingDuration).some(k => ui.pickingDuration[k]) &&
        !e.target.closest(".duration-popover") &&
        (!clickedAction || !durActions.includes(clickedAction.dataset.action))) {
      ui.pickingDuration = {};
      render();
    }

    const nav = e.target.closest("[data-view]");
    if (nav) { switchView(nav.dataset.view); return; }

    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id;

    if (action === "close-modal") { closeModal(); return; }

    /* Todos */
    if (action === "pick-priority") {
      const p = el.dataset.priority;
      if (!PRIORITY_META[p]) return;
      document.getElementById("dlgPriority").value = p;
      document.querySelectorAll(".prio-picker .prio-opt").forEach(b => b.classList.toggle("active", b === el));
      return;
    }
    if (action === "cycle-priority") {
      const t = state.todos.find(x => x.id === id);
      if (t) {
        const i = PRIORITY_LEVELS.indexOf(todoPriority(t));
        t.priority = PRIORITY_LEVELS[(i + 1) % PRIORITY_LEVELS.length];
        markChanged(); render();
      }
      return;
    }
    if (action === "toggle-todo") {
      const t = state.todos.find(x => x.id === id);
      if (t) { t.done = !t.done; markChanged(); render(); }
      return;
    }
    if (action === "delete-todo") {
      state.todos = state.todos.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "edit-todo") {
      todoDialog(state.todos.find(x => x.id === id));
      return;
    }
    if (action === "save-todo-dialog") {
      const title = document.getElementById("dlgTitle").value.trim();
      if (!title) { toast("请填写事项内容"); return; }
      const startDate = document.getElementById("dlgStartDate").value || todayStr();
      const date = document.getElementById("dlgDate").value;
      if (date && date < startDate) { toast("截止日期不能早于开始日期"); return; }
      const priority = document.getElementById("dlgPriority").value || "P2";
      if (id) {
        const t = state.todos.find(x => x.id === id);
        if (t) Object.assign(t, { title, startDate, date, priority });
      } else {
        state.todos.push({ id: uid(), title, startDate, date, priority, done: false, createdAt: Date.now() });
      }
      markChanged(); closeModal(); render();
      return;
    }
    if (action === "cal-prev" || action === "cal-next") {
      ui.calMonth += action === "cal-prev" ? -1 : 1;
      if (ui.calMonth < 0) { ui.calMonth = 11; ui.calYear--; }
      if (ui.calMonth > 11) { ui.calMonth = 0; ui.calYear++; }
      render(); return;
    }
    if (action === "cal-today") {
      const now = new Date();
      ui.calYear = now.getFullYear(); ui.calMonth = now.getMonth(); ui.calSelected = todayStr();
      render(); return;
    }
    if (action === "cal-select") { ui.calSelected = el.dataset.date; render(); scrollToDayPanel(); return; }
    if (action === "cal-add") { todoDialog(null, el.dataset.date); return; }

    /* Habits */
    if (action === "toggle-checkin") {
      if (!state.checkins[id]) state.checkins[id] = {};
      const today = todayStr();
      if (state.checkins[id][today]) delete state.checkins[id][today];
      else state.checkins[id][today] = true;
      markChanged(); render();
      return;
    }
    if (action === "habit-quick-check") {
      // 独立明显的打卡按钮：未打卡则打卡并展开时长选择 + 动效；已打卡则收起/取消
      if (!state.checkins[id]) state.checkins[id] = {};
      const today = todayStr();
      if (state.checkins[id][today]) {
        delete state.checkins[id][today];
        ui.pickingDuration[id] = false;
        markChanged(); render();
      } else {
        state.checkins[id][today] = true;
        ui.pickingDuration[id] = true;
        ui.flashHabit = id;
        markChanged(); render();
      }
      return;
    }
    if (action === "pick-duration") {
      ui.pickingDuration[id] = !ui.pickingDuration[id];
      render();
      return;
    }
    if (action === "toggle-heatmap") {
      ui.openHeatmap[id] = !ui.openHeatmap[id];
      render();
      return;
    }
    if (action === "checkin-duration") {
      if (!state.checkins[id]) state.checkins[id] = {};
      const today = todayStr();
      const dur = el.dataset.duration;
      if (state.checkins[id][today] === dur) delete state.checkins[id][today];
      else { state.checkins[id][today] = dur; ui.flashHabit = id; }
      ui.pickingDuration[id] = false;
      markChanged(); render();
      return;
    }
    if (action === "clear-checkin") {
      if (state.checkins[id]) { delete state.checkins[id][todayStr()]; ui.pickingDuration[id] = false; markChanged(); render(); }
      return;
    }
    if (action === "add-habit") { habitDialog(null, el.dataset.group); return; }
    if (action === "edit-habit") { habitDialog(state.habits.find(x => x.id === id)); return; }
    if (action === "save-habit-dialog") {
      const name = document.getElementById("dlgHabitName").value.trim();
      if (!name) { toast("请填写项目名称"); return; }
      const groupNew = document.getElementById("dlgHabitGroupNew").value.trim();
      const group = groupNew || document.getElementById("dlgHabitGroup").value || "学习";
      if (id) {
        const hb = state.habits.find(x => x.id === id);
        if (hb) { hb.name = name; hb.group = group; }
      } else {
        const color = el.dataset.color || HABIT_COLORS[state.habits.length % HABIT_COLORS.length];
        state.habits.push({ id: uid(), name, group, color, createdAt: Date.now() });
      }
      markChanged(); closeModal(); render();
      return;
    }
    if (action === "delete-habit") {
      const hb = state.habits.find(x => x.id === id);
      if (hb && confirm("删除打卡项目「" + hb.name + "」及其全部打卡记录？")) {
        state.habits = state.habits.filter(x => x.id !== id);
        delete state.checkins[id];
        markChanged(); render(); toast("已删除项目");
      }
      return;
    }

    /* Insights */
    if (action === "cat-select") { ui.activeCat = id; ui.activeCluster = "all"; render(); return; }
    if (action === "cat-add") { catDialog(); return; }
    if (action === "cat-rename") { e.stopPropagation(); catRenameDialog(catById(id)); return; }
    if (action === "cat-delete") {
      e.stopPropagation();
      const c = catById(id);
      if (!c) return;
      const cnt = state.insights.filter(i => i.categoryId === id).length;
      if (!confirm("删除类别「" + c.name + "」？" + (cnt ? "该类别下 " + cnt + " 条见解也会一并删除。" : ""))) return;
      state.insightCategories = state.insightCategories.filter(x => x.id !== id);
      state.insights = state.insights.filter(i => i.categoryId !== id);
      if (ui.activeCat === id) { ui.activeCat = "all"; ui.activeCluster = "all"; }
      markChanged(); render(); toast("已删除类别");
      return;
    }
    if (action === "save-cat-dialog") {
      const name = document.getElementById("dlgCatName").value.trim();
      if (!name) { toast("请填写类别名称"); return; }
      const c = { id: uid(), name, createdAt: Date.now() };
      state.insightCategories.push(c);
      ui.activeCat = c.id; ui.activeCluster = "all";
      markChanged(); closeModal(); render();
      return;
    }
    if (action === "save-cat-rename") {
      const name = document.getElementById("dlgCatName").value.trim();
      if (!name) { toast("请填写类别名称"); return; }
      const c = catById(id);
      if (c) c.name = name;
      markChanged(); closeModal(); render(); toast("已重命名");
      return;
    }
    if (action === "cluster-select") { ui.activeCluster = el.dataset.cluster; render(); return; }
    if (action === "insight-expand") {
      ui.expandedInsights[id] = !ui.expandedInsights[id];
      render(); return;
    }
    if (action === "add-insight") {
      if (!state.insightCategories.length) { toast("请先新增一个类别"); return; }
      insightDialog(null); return;
    }
    if (action === "edit-insight") { insightDialog(state.insights.find(x => x.id === id)); return; }
    if (action === "save-insight-dialog") {
      const title = document.getElementById("dlgInsightTitle").value.trim();
      const content = document.getElementById("dlgInsightContent").value.trim();
      if (!title && !content) { toast("写点内容再保存吧"); return; }
      const categoryId = document.getElementById("dlgInsightCat").value;
      const cluster = document.getElementById("dlgInsightCluster").value.trim();
      const source = document.getElementById("dlgInsightSource").value.trim();
      const date = document.getElementById("dlgInsightDate").value || todayStr();
      if (id) {
        const item = state.insights.find(x => x.id === id);
        if (item) Object.assign(item, { title, content, categoryId, cluster, source, date, updatedAt: Date.now() });
      } else {
        state.insights.push({ id: uid(), title, content, categoryId, cluster, source, date, createdAt: Date.now() });
      }
      markChanged(); closeModal(); render();
      return;
    }
    if (action === "delete-insight") {
      if (!confirm("删除这条见解？")) return;
      state.insights = state.insights.filter(x => x.id !== id);
      state.reviewPool = state.reviewPool.filter(p => !(p.sourceType === "insight" && p.sourceId === id));
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "insight-to-review") {
      const i = state.insights.find(x => x.id === id);
      if (!i) return;
      addToReviewPool("insight", i.id, i.title, i.content || "");
      return;
    }

    /* Overview "查看更多" */
    if (action === "ov-goto-todos") { switchView("todos"); return; }
    if (action === "ov-goto-review") { switchView("review"); return; }
    if (action === "ov-goto-days") { ui.journalTab = "days"; switchView("journal"); return; }

    /* Journal */
    if (action === "trend-prev") { ui.trendWeekOffset = (ui.trendWeekOffset || 0) - 1; render(); return; }
    if (action === "trend-next") { ui.trendWeekOffset = (ui.trendWeekOffset || 0) + 1; render(); return; }
    if (action === "trend-today") { ui.trendWeekOffset = 0; render(); return; }
    if (action === "journal-tab") { ui.journalTab = el.dataset.tab; render(); return; }
    if (action === "journal-daily-tab") { ui.journalDailyTab = el.dataset.tab; render(); return; }
    if (action === "mood-stat-prev") { ui.moodStatYear--; render(); return; }
    if (action === "mood-stat-next") { ui.moodStatYear++; render(); return; }
    if (action === "mood-stat-today") { ui.moodStatYear = new Date().getFullYear(); render(); return; }
    if (action === "mood-stat-mode") { ui.moodStatMode = el.dataset.mode; render(); return; }
    if (action === "add-journal") { journalDialog(null); return; }
    if (action === "edit-journal") { journalDialog(state.journalLogs.find(x => x.id === id)); return; }
    if (action === "clear-mood") {
      const hero = document.getElementById("dlgJHero");
      if (hero) { hero.dataset.moodKey = ""; const hid = hero.querySelector("input[type=hidden]"); if (hid) hid.value = ""; }
      const word = document.getElementById("dlgJWord");
      if (word) word.textContent = "未记心情";
      const title = document.querySelector("#dlgJHero .mood-hero-title");
      if (title) title.textContent = "未记心情";
      return;
    }
    if (action === "save-journal-dialog") {
      const date = document.getElementById("dlgJDate").value || todayStr();
      const rec = {
        date,
        illness: document.getElementById("dlgJIllness").value.trim(),
        period: document.getElementById("dlgJPeriod").checked,
        sleepHours: document.getElementById("dlgJSleepH").value.trim(),
        sleepQuality: document.getElementById("dlgJSleepQ").value,
        mood: document.getElementById("dlgJMood").value,
        note: document.getElementById("dlgJNote").value.trim()
      };
      if (id) {
        const j = state.journalLogs.find(x => x.id === id);
        if (j) Object.assign(j, rec, { updatedAt: Date.now() });
      } else {
        rec.id = uid(); rec.createdAt = Date.now();
        state.journalLogs.push(rec);
      }
      markChanged(); closeModal(); render(); toast("已保存");
      return;
    }
    if (action === "delete-journal") {
      if (!confirm("删除这条身心记录？")) return;
      state.journalLogs = state.journalLogs.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "period-cal-prev" || action === "period-cal-next") {
      const delta = action === "period-cal-prev" ? -1 : 1;
      let y = ui.periodCalYear, m = ui.periodCalMonth + delta;
      if (m < 0) { m = 11; y--; }
      if (m > 11) { m = 0; y++; }
      ui.periodCalYear = y; ui.periodCalMonth = m;
      render(); return;
    }
    if (action === "period-cal-today") {
      const now = new Date();
      ui.periodCalYear = now.getFullYear(); ui.periodCalMonth = now.getMonth();
      render(); return;
    }
    if (action === "add-period") { periodDialog(); return; }
    if (action === "save-period-dialog") {
      const start = document.getElementById("dlgPeriodStart").value;
      const end = document.getElementById("dlgPeriodEnd").value;
      if (!start) { toast("请选择开始日期"); return; }
      if (end && end < start) { toast("结束日期不能早于开始日期"); return; }
      state.periodRecords.push({ id: uid(), start, end });
      state.periodRecords.sort((a, b) => a.start.localeCompare(b.start));
      markChanged(); closeModal(); render(); toast("已记录经期");
      return;
    }
    if (action === "delete-period") {
      if (!confirm("删除这条经期记录？")) return;
      state.periodRecords = state.periodRecords.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "period-config") { periodConfigDialog(); return; }
    if (action === "save-period-config") {
      const cl = Math.min(60, Math.max(15, Number(document.getElementById("dlgCycleLen").value) || 28));
      const pl = Math.min(15, Math.max(1, Number(document.getElementById("dlgPeriodLen").value) || 5));
      state.periodConfig = { cycleLen: cl, periodLen: pl };
      markChanged(); closeModal(); render(); toast("周期设置已保存");
      return;
    }
    if (action === "add-milestone") { milestoneDialog(null); return; }
    if (action === "edit-milestone") { milestoneDialog(state.milestones.find(x => x.id === id)); return; }
    if (action === "save-milestone-dialog") {
      const title = document.getElementById("dlgMsTitle").value.trim();
      const date = document.getElementById("dlgMsDate").value;
      const image = document.getElementById("dlgMsImageData").value || "";
      let accent = document.getElementById("dlgMsAccent").value || "";
      if (image && !accent) accent = imageAccentCache[image] || "";
      if (!title || !date) { toast("请填写名称和日期"); return; }
      if (id) {
        const m = state.milestones.find(x => x.id === id);
        if (m) Object.assign(m, { title, date, image, accent });
      } else {
        state.milestones.push({ id: uid(), title, date, image, accent, createdAt: Date.now() });
      }
      markChanged(); closeModal(); render();
      return;
    }
    if (action === "delete-milestone") {
      if (!confirm("删除这个重要日子？")) return;
      state.milestones = state.milestones.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "hide-festival") {
      state.hiddenFestivals = state.hiddenFestivals || [];
      if (!state.hiddenFestivals.includes(id)) state.hiddenFestivals.push(id);
      markChanged(); render(); toast("已隐藏此默认节日，可在「恢复默认节日」找回");
      return;
    }
    if (action === "restore-festivals") {
      state.hiddenFestivals = [];
      markChanged(); render(); toast("已恢复默认节日");
      return;
    }

    /* News */
    if (action === "news-dir") { ui.newsDirection = el.dataset.dir; render(); return; }
    if (action === "add-news") { newsDialog(null); return; }
    if (action === "edit-news") { newsDialog(state.news.find(x => x.id === id)); return; }
    if (action === "save-news-dialog") {
      const title = document.getElementById("dlgNewsTitle").value.trim();
      if (!title) { toast("请填写新闻标题"); return; }
      const rec = {
        direction: document.getElementById("dlgNewsDir").value,
        date: document.getElementById("dlgNewsDate").value || todayStr(),
        title,
        summary: document.getElementById("dlgNewsSummary").value.trim(),
        analysis: document.getElementById("dlgNewsAnalysis").value.trim(),
        source: document.getElementById("dlgNewsSource").value.trim(),
        sourceUrl: document.getElementById("dlgNewsUrl").value.trim()
      };
      if (id) {
        const n = state.news.find(x => x.id === id);
        if (n) Object.assign(n, rec, { updatedAt: Date.now() });
      } else {
        rec.id = uid(); rec.createdAt = Date.now();
        state.news.push(rec);
      }
      markChanged(); closeModal(); render(); toast("已保存");
      return;
    }
    if (action === "delete-news") {
      if (!confirm("删除这条新闻？")) return;
      state.news = state.news.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "news-to-review") {
      const n = state.news.find(x => x.id === id);
      if (!n) return;
      addToReviewPool("news", n.id, n.title, (n.summary || "") + (n.analysis ? "\n解读：" + n.analysis : ""));
      return;
    }
    if (action === "news-learned") {
      const n = state.news.find(x => x.id === id);
      if (!n) return;
      n.learnedDates = Array.isArray(n.learnedDates) ? n.learnedDates : [];
      const t = todayStr();
      const idx = n.learnedDates.indexOf(t);
      if (idx >= 0) { n.learnedDates.splice(idx, 1); toast("已取消今日学习标记"); }
      else { n.learnedDates.push(t); toast("已标记今日完成学习"); }
      markChanged(); render();
      return;
    }

    /* Inspiration */
    if (action === "insp-filter") { ui.inspFilter = el.dataset.filter; render(); return; }
    if (action === "add-insp") { inspDialog(null); return; }
    if (action === "edit-insp") { inspDialog(state.inspirations.find(x => x.id === id)); return; }
    if (action === "save-insp-dialog") {
      const title = document.getElementById("dlgInspTitle").value.trim();
      if (!title) { toast("请填写标题"); return; }
      const rec = {
        type: document.getElementById("dlgInspType").value,
        title,
        url: document.getElementById("dlgInspUrl").value.trim(),
        note: document.getElementById("dlgInspNote").value.trim()
      };
      if (id) {
        const x = state.inspirations.find(a => a.id === id);
        if (x) Object.assign(x, rec, { updatedAt: Date.now() });
      } else {
        rec.id = uid(); rec.status = "want"; rec.createdAt = Date.now();
        state.inspirations.push(rec);
      }
      markChanged(); closeModal(); render(); toast("已收集");
      return;
    }
    if (action === "delete-insp") {
      if (!confirm("删除这条灵感？")) return;
      state.inspirations = state.inspirations.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }
    if (action === "insp-status") {
      const x = state.inspirations.find(a => a.id === id);
      if (x) { x.status = el.dataset.status; markChanged(); render(); }
      return;
    }

    /* Retro */
    if (action === "retro-period") { ui.retroPeriod = el.dataset.period; render(); return; }
    if (action === "add-retro") { retroDialog(null); return; }
    if (action === "edit-retro") { retroDialog(state.retros.find(x => x.id === id)); return; }
    if (action === "save-retro-dialog") {
      const label = document.getElementById("dlgRetroLabel").value.trim() || (ui.retroPeriod === "week" ? "本周复盘" : "本月复盘");
      const rec = {
        periodType: ui.retroPeriod, label,
        good: document.getElementById("dlgRetroGood").value.trim(),
        improve: document.getElementById("dlgRetroImprove").value.trim(),
        next: document.getElementById("dlgRetroNext").value.trim()
      };
      if (id) {
        const r = state.retros.find(x => x.id === id);
        if (r) Object.assign(r, rec, { updatedAt: Date.now() });
      } else {
        rec.id = uid(); rec.createdAt = Date.now();
        state.retros.push(rec);
      }
      markChanged(); closeModal(); render(); toast("复盘已保存");
      return;
    }
    if (action === "delete-retro") {
      if (!confirm("删除这份复盘？")) return;
      state.retros = state.retros.filter(x => x.id !== id);
      markChanged(); render(); toast("已删除");
      return;
    }

    /* Review */
    if (action === "review-tab") {
      ui.reviewTab = el.dataset.tab;
      if (ui.reviewTab === "session") { ui.reviewQueue = null; ui.reviewResult = null; }
      render(); return;
    }
    if (action === "add-pool-item") { poolItemDialog(); return; }
    if (action === "save-pool-dialog") {
      const title = document.getElementById("dlgPoolTitle").value.trim();
      const content = document.getElementById("dlgPoolContent").value.trim();
      if (!title) { toast("请填写知识点"); return; }
      addToReviewPool("manual", uid(), title, content);
      closeModal(); return;
    }
    if (action === "delete-pool-item") {
      state.reviewPool = state.reviewPool.filter(x => x.id !== id);
      markChanged(); render(); toast("已移出复习池");
      return;
    }
    if (action === "review-grade") {
      const grade = el.dataset.grade;
      const item = state.reviewPool.find(p => p.id === ui.reviewQueue[ui.reviewIdx]);
      if (!item) return;
      const today = todayStr();
      const box = item.box || 0;
      let newBox, interval;
      if (grade === "remember") { newBox = Math.min(box + 1, EBB_INTERVALS.length - 1); interval = EBB_INTERVALS[newBox]; }
      else if (grade === "fuzzy") { newBox = Math.max(0, box - 1); interval = Math.max(1, Math.round(EBB_INTERVALS[newBox] / 2)); }
      else { newBox = 0; interval = 1; }
      item.box = newBox;
      item.due = addDays(today, interval);
      item.lastGrade = grade;
      item.history = item.history || [];
      item.history.push({ date: today, grade });
      if (!state.reviewLog[today]) state.reviewLog[today] = { remember: 0, fuzzy: 0, forgot: 0, total: 0 };
      state.reviewLog[today][grade] = (state.reviewLog[today][grade] || 0) + 1;
      state.reviewLog[today].total = (state.reviewLog[today].total || 0) + 1;
      ui.reviewResult = { grade, feedback: ruleFeedback(grade, item) };
      markChanged(); render();
      // 若配了 AI Key，异步获取个性化点评后刷新
      if (aiEnabled()) {
        aiFeedback(grade, item).then(txt => {
          const cur = state.reviewPool.find(p => p.id === item.id);
          if (ui.reviewResult && cur && cur.id === item.id) {
            ui.reviewResult.feedback = txt;
            if (ui.view === "review" && ui.reviewTab === "session") render();
          }
        });
      }
      return;
    }
    if (action === "review-next") {
      ui.reviewIdx++;
      ui.reviewResult = null;
      render(); return;
    }
    if (action === "review-restart") {
      ui.reviewQueue = null; ui.reviewResult = null; render(); return;
    }

    /* More sheet */
    if (action === "more-menu") { openMore(); return; }
    if (action === "close-more") { closeMore(); return; }

    /* Settings */
    if (action === "sync-now") { await syncNow(true); return; }
    if (action === "switch-view") { ui.syncBackendView = el.dataset.view; render(); return; }
    if (action === "switch-back-sb") {
      try {
        await switchToSupabase();
        ui.syncBackendView = "sb";
        render();
        toast("已切回 Supabase，数据已保留");
      } catch (e) { toast("切回失败：" + e.message); }
      return;
    }
    if (action === "install-app") {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        if (choice && choice.outcome === "accepted") toast("正在安装到桌面…");
      }
      return;
    }
    if (action === "dismiss-remind") { remindQueue = []; const el = document.getElementById("remindBanner"); if (el) el.hidden = true; return; }
    if (action === "toggle-remind") { state.remindEnabled = !state.remindEnabled; markChanged(); render(); toast(state.remindEnabled ? "已开启提醒" : "已关闭提醒"); return; }
    if (action === "ask-notify") { askNotifyPermission(); return; }
    if (action === "ai-preset") {
      const presets = {
        doubao: { url: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seed-2-2-turbo-261215" },
        deepseek: { url: "https://api.deepseek.com/v1", model: "deepseek-chat" }
      };
      const p = presets[el.getAttribute("data-preset")];
      if (p) {
        const f = document.getElementById("aiForm");
        if (f) {
          f.elements.aiUrl.value = p.url;
          f.elements.aiModel.value = p.model;
          toast("已填入" + (el.getAttribute("data-preset") === "doubao" ? "豆包" : "DeepSeek") + "地址与模型名，请补上 API Key 后保存");
        }
      }
      return;
    }
    if (action === "copy-sql") {
      try {
        await navigator.clipboard.writeText(SQL_SETUP);
        toast("SQL 已复制");
      } catch (err) { toast("复制失败，请手动选中复制"); }
      return;
    }
    if (action === "export-data") {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "工作台备份-" + todayStr() + ".json";
      a.click();
      URL.revokeObjectURL(a.href);
      toast("已导出备份");
      return;
    }
    if (action === "import-data") {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".json,application/json";
      inp.onchange = () => {
        const f = inp.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(reader.result);
            if (!data || !Array.isArray(data.todos)) throw new Error("格式不正确");
            if (!confirm("导入将覆盖当前设备的全部数据，确定继续？")) return;
            state = data;
            markChanged(); render(); toast("导入成功");
          } catch (err) { toast("导入失败：" + err.message); }
        };
        reader.readAsText(f);
      };
      inp.click();
      return;
    }
    if (action === "clear-data") {
      if (!confirm("确定清空本设备的全部数据？此操作不可撤销（如已开启云同步，云端数据仍会保留）。")) return;
      state = defaultState();
      markChanged(); render(); toast("已清空");
      return;
    }
    if (action === "check-update") {
      // 先确保本地最新数据落到 localStorage，再强制更新 SW 并刷新到最新版
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
      toast("正在检查并获取最新版本…");
      (async () => {
        try {
          if ("caches" in window) {
            const keys = await caches.keys();
            await Promise.all(keys.filter(k => k.indexOf("wb-shell-") === 0).map(k => caches.delete(k)));
          }
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) await reg.update();
          }
        } catch (e) {}
        location.reload();
      })();
      return;
    }
  });

  document.addEventListener("submit", async (e) => {
    if (e.target.id === "syncForm") {
      e.preventDefault();
      config.provider = "supabase";
      config.url = e.target.elements.url.value.trim().replace(/\/+$/, "");
      config.key = e.target.elements.key.value.trim();
      config.space = e.target.elements.space.value.trim();
      saveConfig();
      toast("配置已保存");
      syncNow(true);
    }
    if (e.target.id === "gtForm") {
      e.preventDefault();
      const owner = e.target.elements.giteeOwner.value.trim();
      const repo = e.target.elements.giteeRepo.value.trim();
      const token = e.target.elements.giteeToken.value.trim();
      const branch = (e.target.elements.giteeBranch && e.target.elements.giteeBranch.value.trim()) || DEFAULT_GITEE_BRANCH;
      const path = (e.target.elements.giteePath && e.target.elements.giteePath.value.trim()) || "data/state.json";
      if (!owner || !repo || !token) { toast("请填写 Gitee 用户名、仓库名和私人令牌"); return; }
      if (isGitee()) {
        // 已在国内云，仅更新配置并重连
        config.giteeOwner = owner; config.giteeRepo = repo; config.giteeToken = token;
        config.giteeBranch = branch; config.giteePath = path.replace(/^\/+/, "");
        saveConfig();
        toast("配置已保存");
        syncNow(true);
      } else {
        // 首次从 Supabase 切换到国内云：自动迁移所有数据
        toast("正在切换并迁移数据，请稍候…");
        try {
          const r = await switchToGitee(owner, repo, token, branch, path);
          ui.syncBackendView = "gt";
          render();
          toast("已合并本机与云端数据并切换到国内云（共 " + r.weight + " 条，原有记录全部保留），以后免 VPN 自动同步");
        } catch (err) { toast("切换失败：" + err.message); }
      }
    }
    if (e.target.id === "aiForm") {
      e.preventDefault();
      config.aiUrl = e.target.elements.aiUrl.value.trim().replace(/\/+$/, "");
      config.aiKey = e.target.elements.aiKey.value.trim();
      config.aiModel = e.target.elements.aiModel.value.trim();
      saveConfig();
      applyAiConfigToState(); // 写入 state，随云端同步保存，换设备/重装免重输
      markChanged();
      toast("AI 设置已保存并同步到云端（下次打开无需重新输入）");
      render();
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "insightSearch") {
      ui.insightSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const newInp = document.getElementById("insightSearch");
      if (newInp) { newInp.focus(); newInp.setSelectionRange(pos, pos); }
    }
  });

  document.getElementById("modalClose").addEventListener("click", closeModal);
  document.getElementById("modalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "modalBackdrop") closeModal();
  });
  document.getElementById("moreBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "moreBackdrop") closeMore();
  });
  document.getElementById("syncPill").addEventListener("click", () => switchView("settings"));
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (ui.view === "settings") render();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    toast("已安装到桌面，可从桌面图标直接打开");
    if (ui.view === "settings") render();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!document.getElementById("modalBackdrop").hidden) closeModal();
      else if (!document.getElementById("moreBackdrop").hidden) closeMore();
    }
  });

  /* ---------- Daily news feed (written by automation) ---------- */
  async function loadNewsFeed() {
    try {
      const res = await fetchWithTimeout("news-feed.json", { cache: "no-store" }, 8000);
      if (!res.ok) return;
      const feed = await res.json();
      const items = Array.isArray(feed) ? feed : (feed && feed.items) || [];
      if (!items.length) return;
      // 自动新闻（auto- 前缀）以 news-feed.json 为准整体替换，避免精简/修改后旧条目残留在本地缓存
      // 保留用户已标记的学习日期（learnedDates），不被每日抓取覆盖
      const oldById = {};
      state.news.forEach(n => { if (n && n.id) oldById[n.id] = n; });
      const manual = state.news.filter(n => !(n.id || "").startsWith("auto-"));
      const auto = items.filter(it => it && it.id && it.title).map(it => ({
        id: it.id, date: it.date || todayStr(), direction: it.direction || "综合",
        title: it.title, summary: it.summary || "", analysis: it.analysis || "",
        source: it.source || "", sourceUrl: it.sourceUrl || "",
        learnedDates: (oldById[it.id] && oldById[it.id].learnedDates) || [],
        createdAt: oldById[it.id] ? oldById[it.id].createdAt : Date.now()
      }));
      const merged = manual.concat(auto);
      // 无变化则不重复写入
      const sig = JSON.stringify(merged.map(n => [n.id, n.title, n.analysis]));
      if (sig === JSON.stringify(state.news.map(n => [n.id, n.title, n.analysis]))) return;
      state.news = merged;
      markChanged();
      autoDailyQuiz(true);
      if (ui.view === "news" || ui.view === "overview" || ui.view === "review") render();
    } catch (e) { /* 本地 file:// 打开或无联网时静默忽略 */ }
  }

  /* ---------- Init ---------- */
  const now = new Date();
  document.getElementById("todayChip").textContent = now.getFullYear() + "年" + (now.getMonth() + 1) + "月" + now.getDate() + "日 " + weekdayCN(todayStr());
  document.getElementById("sidebarDate").textContent = (now.getMonth() + 1) + "月" + now.getDate() + "日 · " + weekdayCN(todayStr());
  setSyncStatus(syncEnabled() ? "idle" : "idle");
  render();
  checkReminders(true);
  // 跨天时（页面长时间未刷新）自动生成当日提问并刷新视图；每分钟检查提醒
  let lastRenderDay = todayStr();
  setInterval(() => {
    const d = todayStr();
    if (d !== lastRenderDay) {
      lastRenderDay = d;
      ui.reviewQueue = null; ui.reviewResult = null;
      autoDailyQuiz();
      render();
    }
    checkReminders(false);
  }, 60000);
  // 云同步必须立即启动：新闻源较慢/失败时若等待它，云端数据会迟迟拉不回来。
  // 新闻抓取独立异步进行，其 markChanged() 会在同步互斥锁内再触发一次同步，
  // 保证最终推送的仍是最新条目，且 hasUserData 防护确保不会用空状态覆盖云端。
  if (syncEnabled()) syncNow(false);
  loadNewsFeed();
})();
