// UZESPORT Telegram bot. No dependencies: Node 20+ (built-in fetch).
// The token comes from the BOT_TOKEN secret, never from this file.
const TOKEN = process.env.BOT_TOKEN;
if (!TOKEN) { console.error('BOT_TOKEN is missing'); process.exit(1); }
const SITE = process.env.SITE_URL || 'https://uzesport.web.app';
const RUN_MINUTES = +(process.env.RUN_MINUTES || 340); // GitHub Actions jobs may run up to 6 h
const API = `https://api.telegram.org/bot${TOKEN}/`;

/* ---------- Firebase: the bot signs in with its own login and writes to tgUsers ---------- */
// FB_API_KEY is the public web key (it is in the site too). FB_BOT_EMAIL / FB_BOT_PASS come from GitHub secrets.
const FB = { key: process.env.FB_API_KEY, email: process.env.FB_BOT_EMAIL, pass: process.env.FB_BOT_PASS, project: process.env.FB_PROJECT || 'uzesport' };
const FB_ON = !!(FB.key && FB.email && FB.pass);
let idToken = '', tokenAt = 0;
async function fbToken() {
  if (idToken && Date.now() - tokenAt < 50 * 60000) return idToken;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FB.key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: FB.email, password: FB.pass, returnSecureToken: true }) });
  const j = await r.json();
  if (!j.idToken) throw new Error('Firebase sign-in failed: ' + (j.error && j.error.message));
  if (!tokenAt) console.log('Firebase bot uid:', j.localId);
  idToken = j.idToken; tokenAt = Date.now(); return idToken;
}
const enc = v => v === null || v === undefined ? { nullValue: null } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : { stringValue: String(v) };
const dec = f => f ? Object.fromEntries(Object.entries(f).map(([k, v]) => [k, 'integerValue' in v ? +v.integerValue : 'timestampValue' in v ? v.timestampValue : 'nullValue' in v ? null : Object.values(v)[0]])) : null;
const docUrl = id => `https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/tgUsers/${id}`;
async function getTgUser(id) {
  if (!FB_ON) return null;
  const r = await fetch(docUrl(id), { headers: { authorization: 'Bearer ' + await fbToken() } });
  if (r.status === 404) return null;
  const j = await r.json(); if (j.error) { console.error('get', j.error.message); return null; }
  return dec(j.fields);
}
async function saveTgUser(id, data) {
  if (!FB_ON) return;
  const mask = Object.keys(data).map(k => 'updateMask.fieldPaths=' + k).join('&');
  const r = await fetch(docUrl(id) + '?' + mask, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + await fbToken() }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }) });
  const j = await r.json(); if (j.error) console.error('save', j.error.message);
}
async function touch(from) {
  const id = String(from.id), old = await getTgUser(id);
  const base = { tgId: from.id, username: from.username || '', firstName: from.first_name || '', lastName: from.last_name || '', lang: from.language_code || '', lastSeen: new Date() };
  if (!old) Object.assign(base, { status: 'started', createdAt: new Date() });
  await saveTgUser(id, base);
  return { ...(old || {}), ...base };
}

/* ---------- bot admins (Telegram user IDs) ---------- */
const ADMINS = (process.env.ADMIN_IDS || '8697085381').split(',').map(x => +x.trim()).filter(Boolean);
const isAdmin = id => ADMINS.includes(id);
const notifyAdmins = text => Promise.all(ADMINS.map(chat_id => tg('sendMessage', { chat_id, text, parse_mode: 'HTML' }).catch(() => {})));
async function listTgUsers() {
  if (!FB_ON) return [];
  const out = []; let page = '';
  do {
    const r = await fetch(docUrl('').replace(/\/$/, '') + '?pageSize=300' + (page ? '&pageToken=' + page : ''), { headers: { authorization: 'Bearer ' + await fbToken() } });
    const j = await r.json(); if (j.error) { console.error('list', j.error.message); break; }
    (j.documents || []).forEach(d => out.push(dec(d.fields))); page = j.nextPageToken || '';
  } while (page);
  return out;
}
const adminKb = { inline_keyboard: [
  [{ text: '📊 Statistika', callback_data: 'a:stats' }, { text: '📋 Soʻnggi 10 ta', callback_data: 'a:last' }],
  [{ text: '📢 Hammaga xabar yuborish', callback_data: 'a:bc' }],
  [{ text: '🛠 Admin panel (sayt)', url: SITE + '/admin.html' }]
] };
const broadcast = new Map(); // admin chat -> 'wait' | { text }
async function adminCallback(q) {
  const chat_id = q.message.chat.id;
  if (!q.data.startsWith('a:')) return false;
  if (!isAdmin(q.from.id)) return true;
  const act = q.data.slice(2);
  if (act === 'stats') {
    const us = await listTgUsers(), reg = us.filter(u => u.status === 'registered'), day = Date.now() - 864e5;
    const games = {}; reg.forEach(u => games[u.game] = (games[u.game] || 0) + 1);
    return tg('sendMessage', { chat_id, parse_mode: 'HTML', reply_markup: adminKb, text: `📊 <b>Statistika</b>\n\n👥 Botga kirganlar: <b>${us.length}</b>\n📝 Roʻyxatdan oʻtganlar: <b>${reg.length}</b>\n🆕 Oxirgi 24 soatda: <b>${us.filter(u => Date.parse(u.createdAt) > day).length}</b>\n\n🎮 Oʻyinlar:\n${Object.entries(games).sort((a, b) => b[1] - a[1]).map(([g, n]) => `• ${esc(g)}: ${n}`).join('\n') || '·'}` });
  }
  if (act === 'last') {
    const reg = (await listTgUsers()).filter(u => u.status === 'registered').sort((a, b) => Date.parse(b.registeredAt || 0) - Date.parse(a.registeredAt || 0)).slice(0, 10);
    return tg('sendMessage', { chat_id, parse_mode: 'HTML', reply_markup: adminKb, text: '📋 <b>Soʻnggi roʻyxatdan oʻtganlar</b>\n\n' + (reg.map((u, i) => `${i + 1}. <b>${esc(u.fullName)}</b>${u.username ? ' @' + esc(u.username) : ''}\n    📱 ${esc(u.phone)} · 📍 ${esc(u.region)} · 🎮 ${esc(u.game)}`).join('\n') || 'Hali hech kim yoʻq.') });
  }
  if (act === 'bc') { broadcast.set(chat_id, 'wait'); return tg('sendMessage', { chat_id, text: '📢 Hammaga yuboriladigan xabarni yozing (yoki /bekor):' }); }
  if (act === 'bcyes') {
    const st = broadcast.get(chat_id); broadcast.delete(chat_id); if (!st || !st.text) return true;
    const us = await listTgUsers(); let ok = 0;
    await tg('editMessageReplyMarkup', { chat_id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } });
    for (const u of us) { if (await tg('sendMessage', { chat_id: u.tgId, text: st.text, reply_markup: { inline_keyboard: [[app('🎮 UZESPORT')]] } })) ok++; await new Promise(r => setTimeout(r, 50)); }
    return tg('sendMessage', { chat_id, text: `✅ Yuborildi: ${ok} / ${us.length}`, reply_markup: adminKb });
  }
  if (act === 'bcno') { broadcast.delete(chat_id); return tg('sendMessage', { chat_id, text: 'Bekor qilindi.', reply_markup: adminKb }); }
  return true;
}
async function adminMessage(m) {
  const chat_id = m.chat.id; if (!isAdmin(m.from.id) || broadcast.get(chat_id) !== 'wait' || !m.text) return false;
  if (m.text === '/bekor') { broadcast.delete(chat_id); await tg('sendMessage', { chat_id, text: 'Bekor qilindi.', reply_markup: adminKb }); return true; }
  broadcast.set(chat_id, { text: m.text });
  await tg('sendMessage', { chat_id, text: '👀 Koʻrib chiqing:\n\n' + m.text, reply_markup: { inline_keyboard: [[{ text: '✅ Yuborish', callback_data: 'a:bcyes' }, { text: '❌ Bekor', callback_data: 'a:bcno' }]] } });
  return true;
}

/* ---------- registration: name -> region -> phone -> game ---------- */
const REGIONS = ['Toshkent shahri', 'Toshkent viloyati', 'Andijon', 'Buxoro', 'Fargʻona', 'Jizzax', 'Xorazm', 'Namangan', 'Navoiy', 'Qashqadaryo', 'Qoraqalpogʻiston', 'Samarqand', 'Sirdaryo', 'Surxondaryo'];
const GAMES = ['PUBG Mobile', 'Call of Duty Mobile', 'Mobile Legends', 'Free Fire', 'CS2', 'Dota 2'];
const pairs = (arr, pre) => { const rows = []; arr.forEach((x, i) => { if (i % 2 === 0) rows.push([]); rows[rows.length - 1].push({ text: x, callback_data: pre + i }); }); return rows; };
const reg = new Map(); // chat id -> { step, data }
const cleanPhone = v => { let d = String(v || '').replace(/\D/g, ''); if (d.length === 9) d = '998' + d; return d.length === 12 && d.startsWith('998') ? '+' + d : null; };

async function startReg(chat_id, from) {
  reg.set(chat_id, { step: 'name', data: {} });
  const full = [from.first_name, from.last_name].filter(Boolean).join(' ');
  return tg('sendMessage', { chat_id, parse_mode: 'HTML', text: '📝 <b>Roʻyxatdan oʻtish</b> (4 qadam)\n\n1/4. Ism va familiyangizni yozing:', reply_markup: full ? { keyboard: [[{ text: full }]], resize_keyboard: true, one_time_keyboard: true } : { remove_keyboard: true } });
}
async function regStep(m) {
  const chat_id = m.chat.id, st = reg.get(chat_id); if (!st) return false;
  if (st.step === 'name') {
    const name = (m.text || '').trim().replace(/\s+/g, ' ');
    if (name.length < 3 || name.length > 60 || name.startsWith('/')) { await tg('sendMessage', { chat_id, text: 'Iltimos, ism va familiyangizni toʻgʻri yozing.' }); return true; }
    st.data.fullName = name; st.step = 'region';
    await tg('sendMessage', { chat_id, text: '2/4. Viloyatingizni tanlang:', reply_markup: { remove_keyboard: true } });
    await tg('sendMessage', { chat_id, text: '📍 Viloyat:', reply_markup: { inline_keyboard: pairs(REGIONS, 'rg:') } });
    return true;
  }
  if (st.step === 'phone') {
    let phone = null;
    if (m.contact) { if (m.contact.user_id && m.contact.user_id !== m.from.id) { await tg('sendMessage', { chat_id, text: 'Iltimos, oʻzingizning raqamingizni yuboring.' }); return true; } phone = cleanPhone(m.contact.phone_number); }
    else phone = cleanPhone(m.text);
    if (!phone) { await tg('sendMessage', { chat_id, text: 'Raqam notoʻgʻri. Pastdagi tugmani bosing yoki +998 XX XXX XX XX koʻrinishida yozing.' }); return true; }
    st.data.phone = phone; st.step = 'game';
    await tg('sendMessage', { chat_id, text: '✅ Raqam qabul qilindi.', reply_markup: { remove_keyboard: true } });
    await tg('sendMessage', { chat_id, text: '4/4. Asosiy oʻyiningiz qaysi?', reply_markup: { inline_keyboard: pairs(GAMES, 'gm:') } });
    return true;
  }
  await tg('sendMessage', { chat_id, text: 'Iltimos, yuqoridagi tugmalardan birini tanlang 👆' });
  return true;
}
async function regCallback(q) {
  const chat_id = q.message.chat.id, st = reg.get(chat_id); if (!st) return false;
  const [kind, i] = q.data.split(':');
  if (kind === 'rg' && st.step === 'region' && REGIONS[+i]) {
    st.data.region = REGIONS[+i]; st.step = 'phone';
    await tg('editMessageText', { chat_id, message_id: q.message.message_id, text: '📍 Viloyat: ' + st.data.region });
    await tg('sendMessage', { chat_id, text: '3/4. Telefon raqamingizni yuboring (pastdagi tugma):', reply_markup: { keyboard: [[{ text: '📱 Raqamni yuborish', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
    return true;
  }
  if (kind === 'gm' && st.step === 'game' && GAMES[+i]) {
    st.data.game = GAMES[+i]; reg.delete(chat_id);
    await tg('editMessageText', { chat_id, message_id: q.message.message_id, text: '🎮 Oʻyin: ' + st.data.game });
    await saveTgUser(String(q.from.id), { ...st.data, tgId: q.from.id, username: q.from.username || '', status: 'registered', registeredAt: new Date(), lastSeen: new Date() });
    notifyAdmins(`🆕 <b>Yangi roʻyxat</b>\n\n👤 ${esc(st.data.fullName)}${q.from.username ? ' (@' + esc(q.from.username) + ')' : ''}\n📱 ${esc(st.data.phone)}\n📍 ${esc(st.data.region)}\n🎮 ${esc(st.data.game)}`);
    await tg('sendMessage', { chat_id, parse_mode: 'HTML', text: `🎉 <b>Tabriklaymiz, roʻyxatdan oʻtdingiz!</b>\n\n👤 ${esc(st.data.fullName)}\n📍 ${esc(st.data.region)}\n📱 ${esc(st.data.phone)}\n🎮 ${esc(st.data.game)}\n\nEndi turnirlarga qoʻshiling 👇`, reply_markup: { inline_keyboard: [[app('🏆 Turnirlar', '#tournaments')], [app('🎮 UZESPORT ilovasini ochish')]] } });
    return true;
  }
  return false;
}

async function tg(method, body = {}) {
  const r = await fetch(API + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!j.ok) console.error(method, j.description);
  return j.result;
}

const app = (text, hash = '') => ({ text, web_app: { url: SITE + '/' + hash } });
const mainKeyboard = {
  inline_keyboard: [
    [app('🎮 UZESPORT ilovasini ochish')],
    [{ text: '📝 Roʻyxatdan oʻtish', callback_data: 'reg' }, { text: '👤 Profilim', callback_data: 'me' }],
    [app('🏆 Turnirlar', '#tournaments'), app('🕹 Arenalar', '#arenas')],
    [app('🖥 Klub bron qilish', '#booking'), app('📊 Reyting', '#leaders')],
    [{ text: 'ℹ️ Biz haqimizda', callback_data: 'about' }, { text: '❓ Yordam', callback_data: 'help' }],
    [{ text: '🌐 Saytni brauzerda ochish', url: SITE }]
  ]
};

const esc = s => String(s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const greet = name => `🔥 <b>Salom, ${esc(name) || 'oʻyinchi'}!</b>

<b>UZESPORT</b>: Oʻzbekistonning mobil esport platformasiga xush kelibsiz! 🇺🇿

🎯 Turnirlarda qatnashing
👥 Jamoa tuzing
🏆 Kubok va sovrinlar uchun kurashing
🖥 Kompyuter klubida joy bron qiling

Pastdagi tugmani bosing va maydonga chiqing 👇`;

const TEXTS = {
  about: `🏆 <b>UZESPORT haqida</b>

Oʻzbekistondagi mobil esport hamjamiyati uchun platforma: PUBG Mobile, Call of Duty Mobile, Mobile Legends, Free Fire, CS2 va Dota 2 boʻyicha turnirlar, reyting va klub bronlari.

1-mavsum tez kunda boshlanadi. Birinchilardan boʻling!`,
  help: `❓ <b>Yordam</b>

/start: bosh menyu
/turnirlar: ochiq turnirlar
/bron: klubda joy bron qilish
/royxat: roʻyxatdan oʻtish
/profil: maʼlumotlarim
/yordam: shu xabar`
};

async function handle(u) {
  if (u.callback_query) {
    const q = u.callback_query;
    await tg('answerCallbackQuery', { callback_query_id: q.id });
    if (await adminCallback(q)) return;
    if (await regCallback(q)) return;
    if (q.data === 'reg') return startReg(q.message.chat.id, q.from);
    if (q.data === 'me') return showProfile(q.message.chat.id, q.from);
    if (TEXTS[q.data]) await tg('sendMessage', { chat_id: q.message.chat.id, text: TEXTS[q.data], parse_mode: 'HTML', reply_markup: { inline_keyboard: [[app('🎮 Ilovani ochish')]] } });
    return;
  }
  const m = u.message; if (!m || (!m.text && !m.contact)) return;
  const cmd = (m.text || '').split(/[\s@]/)[0].toLowerCase();
  const chat_id = m.chat.id;
  if (m.chat.type !== 'private') return;
  if (await adminMessage(m)) return;
  if (cmd.startsWith('/')) reg.delete(chat_id); else if (await regStep(m)) return;
  let me = null; try { me = await touch(m.from); } catch (e) { console.error(e.message); }
  if (cmd === '/start') {
    await tg('sendMessage', { chat_id, text: greet(m.from && m.from.first_name), parse_mode: 'HTML', reply_markup: mainKeyboard });
    if (!me || me.status !== 'registered') return tg('sendMessage', { chat_id, text: '👇 Turnirlarda qatnashish uchun 1 daqiqada roʻyxatdan oʻting:', reply_markup: { inline_keyboard: [[{ text: '📝 Roʻyxatdan oʻtish', callback_data: 'reg' }]] } });
    return;
  }
  if (cmd === '/admin') return isAdmin(m.from.id) ? tg('sendMessage', { chat_id, parse_mode: 'HTML', text: '🛠 <b>Admin menyu</b>\n\nYangi roʻyxatlar haqida sizga avtomatik xabar keladi.', reply_markup: adminKb }) : tg('sendMessage', { chat_id, text: 'Bu buyruq faqat adminlar uchun.' });
  if (cmd === '/royxat' || cmd === '/register') return startReg(chat_id, m.from);
  if (cmd === '/profil') return showProfile(chat_id, m.from);
  if (cmd === '/turnirlar') return tg('sendMessage', { chat_id, text: '🏆 Ochiq turnirlar roʻyxati ilovada:', reply_markup: { inline_keyboard: [[app('🏆 Turnirlarni koʻrish', '#tournaments')]] } });
  if (cmd === '/bron') return tg('sendMessage', { chat_id, text: '🖥 Klubda joy bron qilish:', reply_markup: { inline_keyboard: [[app('🖥 Bron qilish', '#booking')]] } });
  if (cmd === '/yordam' || cmd === '/help') return tg('sendMessage', { chat_id, text: TEXTS.help, parse_mode: 'HTML' });
  return tg('sendMessage', { chat_id, text: 'Quyidagi menyudan tanlang 👇', reply_markup: mainKeyboard });
}

async function showProfile(chat_id, from) {
  const p = await getTgUser(String(from.id)).catch(() => null);
  if (!p || p.status !== 'registered') return tg('sendMessage', { chat_id, text: 'Siz hali roʻyxatdan oʻtmagansiz.', reply_markup: { inline_keyboard: [[{ text: '📝 Roʻyxatdan oʻtish', callback_data: 'reg' }]] } });
  return tg('sendMessage', { chat_id, parse_mode: 'HTML', text: `👤 <b>Profilim</b>\n\nIsm: ${esc(p.fullName)}\nViloyat: ${esc(p.region)}\nTelefon: ${esc(p.phone)}\nOʻyin: ${esc(p.game)}`, reply_markup: { inline_keyboard: [[{ text: '✏️ Qayta toʻldirish', callback_data: 'reg' }], [app('🎮 Ilovani ochish')]] } });
}

async function setup() {
  await tg('setMyCommands', { commands: [
    { command: 'start', description: 'Bosh menyu' },
    { command: 'royxat', description: 'Roʻyxatdan oʻtish' },
    { command: 'profil', description: 'Maʼlumotlarim' },
    { command: 'turnirlar', description: 'Ochiq turnirlar' },
    { command: 'bron', description: 'Klubda joy bron qilish' },
    { command: 'yordam', description: 'Yordam' }
  ] });
  for (const id of ADMINS) await tg('setMyCommands', { scope: { type: 'chat', chat_id: id }, commands: [
    { command: 'admin', description: '🛠 Admin menyu' }, { command: 'start', description: 'Bosh menyu' }, { command: 'royxat', description: 'Roʻyxatdan oʻtish' }, { command: 'profil', description: 'Maʼlumotlarim' } ] });
  await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'UZESPORT', web_app: { url: SITE } } });
  await tg('setMyDescription', { description: 'UZESPORT: Oʻzbekiston mobil esport platformasi. Turnirlar, jamoalar, reyting va klub bronlari. /start ni bosing!' });
  await tg('setMyShortDescription', { short_description: 'Oʻzbekiston mobil esport platformasi 🇺🇿🏆' });
}

const until = Date.now() + RUN_MINUTES * 60000;
let offset = 0;
await setup();
await tg('deleteWebhook', {});
console.log('UZESPORT bot is running', FB_ON ? 'with Firebase saving' : 'WITHOUT Firebase saving (secrets missing)');
if (FB_ON) await fbToken().catch(e => console.error(e.message));
while (Date.now() < until) {
  try {
    const ups = await tg('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }) || [];
    for (const u of ups) { offset = u.update_id + 1; try { await handle(u); } catch (e) { console.error(e); } }
  } catch (e) { console.error(e.message); await new Promise(r => setTimeout(r, 3000)); }
}
// confirm the last batch so the next run does not answer twice
if (offset) await tg('getUpdates', { offset, timeout: 0 });
console.log('run finished, the next scheduled run takes over');
