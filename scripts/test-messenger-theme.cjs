// All API traffic is mocked; no real messages, purchases or account changes.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { randomUUID } = require('node:crypto');
const id = randomUUID(), other = randomUUID(), conversation = randomUUID();
const token = `header.${Buffer.from(JSON.stringify({ sub: id, role: 'user', exp: 9999999999 })).toString('base64url')}.signature`;
let browser, page;
async function run() {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {}) });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await context.addCookies([{ name: 'sm_auth', value: '1', domain: 'localhost', path: '/' }]);
  await context.addInitScript(({ token, conversation }) => {
    localStorage.setItem('sm_token', token);
    if (!localStorage.getItem('connect-love-theme')) localStorage.setItem('connect-love-theme', 'dark');
    if (!localStorage.getItem('connect-love-chat-theme:' + conversation)) localStorage.setItem('connect-love-chat-theme:' + conversation, 'free-cyan');
  }, { token, conversation });
  page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (path.includes('socket.io')) return route.abort();
    if (!['5002', '5003'].includes(url.port)) return route.continue();
    const respond = json => route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': 'http://localhost:3009', 'Access-Control-Allow-Headers': '*' } });
    if (request.method() === 'OPTIONS') return respond({});
    if (!['GET', 'HEAD'].includes(request.method())) writes.push({ path, method: request.method() });
    if (path === '/users/me') return respond({ id, name: 'Theme test', gender: 'female', role: 'user', status: 'active', plan: 'platinum', onboardingCompleted: true, photos: [], referralWelcomePending: false });
    if (path === '/matches') return respond(url.searchParams.get('filter') === 'received' ? [] : [{ id: conversation, senderId: id, receiverId: other, receiver: { id: other, name: 'Theme friend', age: 29, photos: [] }, status: 'MATCHED', createdAt: new Date().toISOString() }]);
    if (path === '/matches/summary') return respond({ active: 1, received: 0, sent: 0, sentSuper: 0, blocked: 0 });
    if (path === '/messages/' + conversation && request.method() === 'GET') return respond([{ id: 'incoming-test', conversationId: conversation, senderId: other, receiverId: id, content: 'Incoming theme test', isRead: true, createdAt: new Date().toISOString() }]);
    if (path === '/first-impressions/received' || path.endsWith('/celebrations')) return respond([]);
    return respond({ items: [], onlineIds: [] });
  });
  await page.goto(`http://localhost:3009/user/messages?id=${conversation}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const input = page.getByPlaceholder('Type a message...', { exact: true });
  await input.waitFor();
  await page.getByText('Incoming theme test', { exact: true }).waitFor();
  async function palette() {
    return page.locator('.chat-theme-surface').evaluate(el => {
      const css = getComputedStyle(el), section = el.querySelector('section'), aside = el.querySelector('aside');
      const input = section.querySelector('input[placeholder="Type a message..."]');
      return { panel: css.getPropertyValue('--chat-panel').trim(), text: css.getPropertyValue('--chat-text').trim(), accent: css.getPropertyValue('--chat-accent').trim(), aside: getComputedStyle(aside).backgroundColor, section: getComputedStyle(section).backgroundColor, input: getComputedStyle(input).backgroundColor };
    });
  }
  let colors = await palette();
  assert.equal(colors.panel, '#111827'); assert.equal(colors.text, '#f8fafc');
  assert.equal(colors.aside, 'rgb(17, 24, 39)'); assert.equal(colors.section, colors.aside);
  assert.equal(colors.input, 'rgb(31, 41, 55)');
  assert.equal(await page.getByText('Incoming theme test', { exact: true }).evaluate(el => {
    while (el && !el.className?.includes?.('bg-[var(--chat-incoming)]')) el = el.parentElement;
    return el ? getComputedStyle(el).backgroundColor : null;
  }), 'rgb(31, 41, 55)', 'incoming bubble follows dark mode');
  const accent = colors.accent;
  await page.getByRole('button', { name: 'Conversation options', exact: true }).click();
  const menu = page.getByText('Chat Themes', { exact: true }); await menu.waitFor();
  const menuBackground = await menu.evaluate(el => getComputedStyle(el.closest('[role="menu"]') || el.parentElement).backgroundColor);
  assert.notEqual(menuBackground, 'rgb(255, 255, 255)');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Switch to light theme', exact: true }).click();
  colors = await palette(); assert.equal(colors.panel, '#ffffff'); assert.equal(colors.text, '#0f172a'); assert.equal(colors.accent, accent);
  await page.reload({ waitUntil: 'domcontentloaded' }); await input.waitFor();
  assert.equal((await palette()).panel, '#ffffff', 'light mode persists');
  await page.getByRole('button', { name: 'Switch to dark theme', exact: true }).click();
  assert.equal((await palette()).panel, '#111827');
  // CSS must follow the actual app root even if a theme event is missed.
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  assert.equal((await palette()).panel, '#ffffff');
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  assert.equal((await palette()).panel, '#111827');
  await page.evaluate(conversation => {
    localStorage.setItem('connect-love-theme', 'light');
    localStorage.setItem('connect-love-chat-theme:' + conversation, '3d-stars');
  }, conversation);
  await page.reload({ waitUntil: 'domcontentloaded' }); await input.waitFor();
  await page.waitForFunction(() => document.querySelector('.chat-theme-surface')?.getAttribute('data-chat-dark') === 'true');
  assert.equal((await palette()).text, '#f8fafc', 'premium dark chat stays readable in light app mode');
  assert.deepEqual(errors, [], 'no browser runtime errors');
  assert(!writes.some(write => write.method === 'POST'), 'theme switching never sends messages or purchases');
  console.log('PASS: dark/light panels, sidebar, composer, menus, persistence, accent preservation and root-theme synchronization. All APIs mocked.');
}
run().catch(async error => { console.error(error); console.error('URL:', page?.url()); process.exitCode = 1; }).finally(async () => { await browser?.close(); });
