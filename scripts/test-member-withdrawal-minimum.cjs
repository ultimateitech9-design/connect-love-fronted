// Member earnings payout APIs are mocked. No real withdrawals or accounts.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const id = randomUUID(), accountId = randomUUID();
const token = `header.${Buffer.from(JSON.stringify({ sub: id, role: 'user', exp: 9999999999 })).toString('base64url')}.signature`;
let browser, page, balance = 999, submitted = [];
async function run() {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {}) });
  const context = await browser.newContext();
  await context.addCookies([{ name: 'sm_auth', value: '1', domain: 'localhost', path: '/' }]);
  await context.addInitScript(value => localStorage.setItem('sm_token', value), token);
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (path.includes('socket.io')) return route.abort();
    if (!['5002', '5003'].includes(url.port)) return route.continue();
    const respond = value => route.fulfill({ json: value, headers: { 'Access-Control-Allow-Origin': 'http://localhost:3009', 'Access-Control-Allow-Headers': '*' } });
    if (request.method() === 'OPTIONS') return respond({});
    if (path === '/users/me') return respond({ id, name: 'Withdrawal test', role: 'user', status: 'active', gender: 'female', plan: 'free', onboardingCompleted: true, referralWelcomePending: false, earnedCoinBalance: balance, coinBalance: 0, photos: ['/connect-love-logo.png'] });
    if (path === '/matches') return respond([]);
    if (path === '/matches/summary') return respond({ active: 0, received: 0, sent: 0, sentSuper: 0, blocked: 0 });
    if (path === '/wallet/payout-accounts') return respond([{ id: accountId, method: 'upi', upiId: 'withdrawal-test@upi' }]);
    if (path === '/wallet/withdrawals') {
      if (request.method() === 'POST') {
        const body = request.postDataJSON(); submitted.push(body); balance -= body.coins;
        return respond({ status: 'pending', message: 'Test withdrawal submitted.' });
      }
      // A stale 500-coin API value must not lower this member page's minimum.
      return respond({ minimum: 500, items: [] });
    }
    return respond({ items: [], onlineIds: [] });
  });
  await page.goto('http://localhost:3009/user/withdraw');
  await page.getByText('You need at least 1000 coins to withdraw.', { exact: true }).waitFor();
  const submit = page.getByRole('button', { name: 'Submit withdrawal request', exact: true });
  assert(await submit.isDisabled());
  balance = 1000; await page.reload();
  const amount = page.getByPlaceholder('Enter coins', { exact: true });
  await page.getByText('1000 coins', { exact: true }).waitFor();
  assert.equal(await amount.getAttribute('min'), '1000');
  await amount.fill('999'); await submit.click();
  assert.equal(submitted.length, 0, '999 coins cannot submit a payout');
  await amount.fill('1000'); await submit.click();
  await page.getByText('Test withdrawal submitted.', { exact: true }).waitFor();
  assert.equal(submitted.length, 1); assert.equal(submitted[0].coins, 1000); assert.equal(submitted[0].accountId, accountId);
  await page.getByText('You need at least 1000 coins to withdraw.', { exact: true }).waitFor();
  assert.deepEqual(errors, [], 'no browser runtime errors');
  console.log('PASS: member page minimum is 1000 coins, 999 balance/amount blocked, 1000 accepted, stale 500 minimum cannot lower UI validation. All payouts mocked.');
}
run().catch(async error => { console.error(error); console.error('Test URL:', page?.url()); console.error('Test page:', await page?.locator('body').innerText().catch(() => 'Unavailable')); process.exitCode = 1; }).finally(async () => { await browser?.close(); });
