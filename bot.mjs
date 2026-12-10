// UZESPORT Telegram bot. No dependencies: Node 20+ (built-in fetch).
// The token comes from the BOT_TOKEN secret, never from this file.
const TOKEN = process.env.BOT_TOKEN;
if (!TOKEN) { console.error('BOT_TOKEN is missing'); process.exit(1); }
const SITE = process.env.SITE_URL || 'https://uzesport.web.app';
const RUN_MINUTES = +(process.env.RUN_MINUTES || 340); // GitHub Actions jobs may run up to 6 h
const API = `https://api.telegram.org/bot${TOKEN}/`;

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

Oʻzbekistondagi mobil esport hamjamiyati uchun platforma: PUBG Mobile, Call of Duty Mobile, Mobile Legends va Free Fire boʻyicha turnirlar, reyting va klub bronlari.

1-mavsum tez kunda boshlanadi. Birinchilardan boʻling!`,
  help: `❓ <b>Yordam</b>

/start: bosh menyu
/turnirlar: ochiq turnirlar
/bron: klubda joy bron qilish
/yordam: shu xabar

Roʻyxatdan oʻtish uchun ilovani oching va <b>Kirish</b> tugmasini bosing.`
};

async function handle(u) {
  if (u.callback_query) {
    const q = u.callback_query;
    await tg('answerCallbackQuery', { callback_query_id: q.id });
    if (TEXTS[q.data]) await tg('sendMessage', { chat_id: q.message.chat.id, text: TEXTS[q.data], parse_mode: 'HTML', reply_markup: { inline_keyboard: [[app('🎮 Ilovani ochish')]] } });
    return;
  }
  const m = u.message; if (!m || !m.text) return;
  const cmd = m.text.split(/[\s@]/)[0].toLowerCase();
  const chat_id = m.chat.id;
  if (cmd === '/start') return tg('sendMessage', { chat_id, text: greet(m.from && m.from.first_name), parse_mode: 'HTML', reply_markup: mainKeyboard });
  if (cmd === '/turnirlar') return tg('sendMessage', { chat_id, text: '🏆 Ochiq turnirlar roʻyxati ilovada:', reply_markup: { inline_keyboard: [[app('🏆 Turnirlarni koʻrish', '#tournaments')]] } });
  if (cmd === '/bron') return tg('sendMessage', { chat_id, text: '🖥 Klubda joy bron qilish:', reply_markup: { inline_keyboard: [[app('🖥 Bron qilish', '#booking')]] } });
  if (cmd === '/yordam' || cmd === '/help') return tg('sendMessage', { chat_id, text: TEXTS.help, parse_mode: 'HTML' });
  return tg('sendMessage', { chat_id, text: 'Quyidagi menyudan tanlang 👇', reply_markup: mainKeyboard });
}

async function setup() {
  await tg('setMyCommands', { commands: [
    { command: 'start', description: 'Bosh menyu' },
    { command: 'turnirlar', description: 'Ochiq turnirlar' },
    { command: 'bron', description: 'Klubda joy bron qilish' },
    { command: 'yordam', description: 'Yordam' }
  ] });
  await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'UZESPORT', web_app: { url: SITE } } });
  await tg('setMyDescription', { description: 'UZESPORT: Oʻzbekiston mobil esport platformasi. Turnirlar, jamoalar, reyting va klub bronlari. /start ni bosing!' });
  await tg('setMyShortDescription', { short_description: 'Oʻzbekiston mobil esport platformasi 🇺🇿🏆' });
}

const until = Date.now() + RUN_MINUTES * 60000;
let offset = 0;
await setup();
await tg('deleteWebhook', {});
console.log('UZESPORT bot is running');
while (Date.now() < until) {
  try {
    const ups = await tg('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }) || [];
    for (const u of ups) { offset = u.update_id + 1; try { await handle(u); } catch (e) { console.error(e); } }
  } catch (e) { console.error(e.message); await new Promise(r => setTimeout(r, 3000)); }
}
// confirm the last batch so the next run does not answer twice
if (offset) await tg('getUpdates', { offset, timeout: 0 });
console.log('run finished, the next scheduled run takes over');
