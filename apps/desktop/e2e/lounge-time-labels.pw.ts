import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import type {} from './lounge-harness';

const historyFile = fileURLToPath(new URL('../../../shared/lounge/browserHistory.ts', import.meta.url));

async function saveMessages(page: Page, web: boolean) {
  return page.evaluate(async ({ web, historyFile }) => {
    const url = `${web ? '/web' : ''}/@fs/${historyFile.replaceAll('\\', '/')}`;
    const history: typeof import('../../../shared/lounge/browserHistory') = await import(url);
    const baseUrl = web ? 'http://127.0.0.1:1' : 'https://lounge.test';
    const email = 'alice@example.test';
    if (web) {
      localStorage.setItem('codex-switch.web.language.v1', 'zh');
      localStorage.setItem('codex-switch.web.session.v1', JSON.stringify({
        baseUrl, email, accessToken: 'offline', refreshToken: 'offline',
      }));
    }
    const store = history.browserLoungeHistory(baseUrl, email);
    const today = new Date();
    const sunday = new Date(today);
    sunday.setDate(today.getDate() - (today.getDay() || 7));
    sunday.setHours(23, 59, 0, 0);
    const monday = new Date(sunday);
    monday.setMinutes(monday.getMinutes() + 2);
    const earlierYear = today.getFullYear() - 1;
    today.setHours(14, 5, 0, 0);
    const messages: [Date, string, string][] = [
      [new Date(earlierYear, 5, 8, 9, 30), 'bob', '这是去年的活动照片。'],
      [sunday, 'lin', '今年的照片明天发给大家。'],
      [monday, 'bob', '收到，谢谢！'],
      [new Date(monday.getTime() + 5 * 60_000), 'sam', '辛苦了。'],
      [new Date(monday.getTime() + 11 * 60_000), 'lin', '我把合照也加上。'],
      [today, 'lin', '照片已经发到群里了。'],
    ];
    for (const [date, id, text] of messages) {
      await store.save({ type: 'message', id: date.toISOString(), text, images: [], sentAt: date.toISOString(),
        sender: { id, account: `${id}@example.test` } });
    }
    const year = sunday.getFullYear() === today.getFullYear() ? '' : `${earlierYear}年`;
    const prefix = today.getDay() === 1 ? '' : '星期一 ';
    return [`${earlierYear}年6月8日 09:30`, `${year}${sunday.getMonth() + 1}月${sunday.getDate()}日 23:59`,
      `${prefix}00:01`, `${prefix}00:12`, '14:05'];
  }, { web, historyFile });
}

test.use({ timezoneId: 'Asia/Shanghai', viewport: { width: 1360, height: 1180 } });

for (const mode of ['local', 'remote', 'web']) {
  test(`${mode}: offline lounge groups messages by local day and calendar week`, async ({ page }) => {
    const web = mode === 'web';
    if (web) test.setTimeout(180_000);
    const root = web ? 'http://127.0.0.1:1486/web/' : '/';
    // Open the origin without starting the app until its local history is ready.
    await page.goto(`${root}@vite/client`);
    const expected = await saveMessages(page, web);
    await page.goto(web ? root : `/e2e/lounge-harness.html?mode=${mode}`);
    await page.getByRole('button', { name: '在线交流', exact: true }).click();
    await expect(page.locator('.lounge-message')).toHaveCount(6);
    const times = page.locator('.lounge-time time');
    await expect(times).toHaveText(expected);
    if (web) await expect(page.locator('.adm-toast-mask')).toHaveCount(0);
    await page.screenshot({ path: `../../.codex-tmp/lounge-date-${mode}.png`, animations: 'disabled' });
    if (mode === 'local') {
      await page.evaluate(() => window.loungeFixture.setLanguage('en'));
      await expect(times.last()).toHaveText('02:05 PM');
      if (expected[2].includes('星期一')) await expect(times.nth(2)).toHaveText('Monday 12:01 AM');
    }
  });
}
