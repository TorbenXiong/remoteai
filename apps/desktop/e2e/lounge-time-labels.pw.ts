import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import type {} from './lounge-harness';

const historyFile = fileURLToPath(new URL('../../../shared/lounge/browserHistory.ts', import.meta.url));
const webRoot = 'http://127.0.0.1:1486/web/';

async function saveMessages(page: Page, mode: string) {
  const web = mode === 'web' || mode === 'mobile';
  // Open the origin without starting the app until its local history is ready.
  await page.goto(`${web ? webRoot : '/'}@vite/client`);
  return page.evaluate(async ({ web, mobile, historyFile }) => {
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
    const monday = new Date(sunday.getTime() + 2 * 60_000);
    const earlierYear = today.getFullYear() - 1;
    const lastJune = new Date(earlierYear, 5, 8, 9, 30);
    today.setHours(14, 5, 0, 0);
    const messages: [Date, string, string][] = [
      [lastJune, 'bob', '这是去年的活动照片。'],
      [sunday, 'lin', '今年的照片明天发给大家。'],
      [monday, 'bob', '收到，谢谢！'],
      [new Date(monday.getTime() + 5 * 60_000), 'sam', '辛苦了。'],
      [new Date(monday.getTime() + 11 * 60_000), 'lin', '我把合照也加上。'],
      [today, 'alice', '照片已经发到群里了。'],
    ];
    for (const [date, id, text] of messages) {
      await store.save({ type: 'message', id: date.toISOString(), text, images: [], sentAt: date.toISOString(),
        sender: { id, account: `${id}@example.test` } });
    }
    if (mobile) {
      const sender = { id: 'bob', account: 'bob@example.test' };
      await store.saveContact!({ user: sender, direct: true, lastMessageAt: lastJune.getTime() });
      await store.save({ type: 'message', id: 'direct-bob', text: '谢谢！', images: [], sentAt: lastJune.toISOString(),
        sender, recipient: { id: 'alice', account: email }, conversation: sender.id });
    }
    const year = sunday.getFullYear() === today.getFullYear() ? '' : `${earlierYear}年`;
    const prefix = today.getDay() === 1 ? '' : '星期一 ';
    return [`${earlierYear}年6月8日 09:30`, `${year}${sunday.getMonth() + 1}月${sunday.getDate()}日 23:59`,
      `${prefix}00:01`, `${prefix}00:06`, `${prefix}00:12`, '14:05'];
  }, { web, mobile: mode === 'mobile', historyFile });
}

test.use({ timezoneId: 'Asia/Shanghai', viewport: { width: 1360, height: 1180 } });

for (const mode of ['local', 'remote', 'web']) {
  test(`${mode}: offline lounge groups messages by local day and calendar week`, async ({ page }) => {
    const web = mode === 'web';
    if (web) test.setTimeout(180_000);
    const expected = await saveMessages(page, mode);
    await page.goto(web ? webRoot : `/e2e/lounge-harness.html?mode=${mode}`);
    await page.getByRole('button', { name: '在线交流', exact: true }).click();
    await expect(page.locator('.lounge-message')).toHaveCount(6);
    const times = page.locator('.lounge-time time');
    // Only desktop groups the 00:06 message with the one exactly five minutes earlier.
    await expect(times).toHaveText(expected.filter(label => !label.endsWith('00:06')));
    if (web) await expect(page.locator('.adm-toast-mask')).toHaveCount(0);
    await page.screenshot({ path: `../../.codex-tmp/lounge-date-${mode}.png`, animations: 'disabled' });
    if (mode === 'local') {
      await page.evaluate(() => window.loungeFixture.setLanguage('en'));
      await expect(times.last()).toHaveText('02:05 PM');
      if (expected[2].includes('星期一')) await expect(times.nth(2)).toHaveText('Monday 12:01 AM');
    }
  });
}

async function expectTimesToFit(times: Locator) {
  expect(await times.evaluateAll(nodes => nodes.every(node => {
    const { left, right } = node.getBoundingClientRect();
    return left >= 0 && right <= innerWidth && node.scrollWidth <= node.clientWidth
      && node.scrollHeight <= node.clientHeight;
  }))).toBe(true);
}

test.describe('mobile web lounge', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [width, fontSize] of [[390, 14], [320, 18]]) {
    test(`${width}px: each message keeps its own local date and time`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height: 844 });
      const expected = await saveMessages(page, 'mobile');
      await page.evaluate(size => localStorage.setItem('codex-switch:global-font-size', String(size)), fontSize);
      await page.goto(webRoot);
      await page.getByRole('tab', { name: '发现', exact: true }).tap();
      const entry = page.locator('.discovery-lounge');
      await entry.tap();
      const group = page.getByRole('button', { name: '群聊', exact: true });
      const direct = page.getByRole('button', { name: '与 bob 私聊', exact: true });
      const back = page.getByRole('button', { name: '返回聊天列表', exact: true });
      await expect(group.locator('time')).toHaveText('14:05');
      await expect(direct).toBeVisible();
      await expect(direct.locator('time')).toHaveCount(0);
      await expect(page.locator('.adm-toast-mask')).toHaveCount(0);
      const path = `../../.codex-tmp/lounge-date-mobile-${width}`;
      await group.tap();
      const times = page.locator('.lounge-message-time');
      await expect(times).toHaveText(expected);
      expect(await times.first().evaluate(node => parseFloat(getComputedStyle(node).fontSize)))
        .toBeCloseTo(9 * fontSize / 14, 1);
      await expectTimesToFit(times);
      await page.screenshot({ path: `${path}-thread.png`, animations: 'disabled' });
      if (width === 320) {
        await page.locator('.lounge-message').first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${path}-thread-top.png`, animations: 'disabled' });
      }
      await back.tap();
      await direct.tap();
      await expect(times).toHaveText([expected[0]]);
      await page.screenshot({ path: `${path}-direct.png`, animations: 'disabled' });
      await back.tap();
      await expect(direct).toContainText('谢谢！');
      await expect(direct.locator('time')).toHaveText(expected[0]);
      await expectTimesToFit(direct.locator('time'));
      await page.screenshot({ path: `${path}-list.png`, animations: 'disabled' });
      await page.getByRole('button', { name: '返回发现', exact: true }).tap();
      await expect(entry).toBeVisible();
    });
  }
});
