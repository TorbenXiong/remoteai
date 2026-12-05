import { expect, test, type Locator } from '@playwright/test';

async function centers(items: Locator) {
  return items.evaluateAll(nodes => nodes.map(node => {
    const { top, height } = node.getBoundingClientRect();
    return top + height / 2;
  }));
}

for (const { plan, cards } of [{ plan: 'plus', cards: 1 }, { plan: 'pro', cards: 3 }, { plan: 'free', cards: 0 }]) {
  test(`aligns the ${plan} pet quota preview`, async ({ page }) => {
    for (const size of [14, 24]) {
      await page.goto('/pet-preview.html?plan=' + plan);
      await page.waitForURL(url => url.pathname === '/');
      await page.evaluate(size => localStorage.setItem('codex-switch:global-font-size', String(size)), size);
      await page.reload();
      const tray = page.locator('.companion-pet-usage-tray[data-kind="quota"]');
      const heading = tray.locator('.companion-pet-usage-heading');
      const cardsLabel = heading.getByRole('img', { name: /重置卡/ });
      if (cards) await expect(cardsLabel).toHaveText(String(cards));
      else await expect(cardsLabel).toHaveCount(0);
      await expect(tray.locator('.companion-pet-usage-metric')).toHaveCount(cards ? 2 : 1);
      for (const group of await heading.locator('small').all()) {
        const pair = group.locator(':scope > svg, :scope > span');
        await expect(pair).toHaveCount(2);
        const [icon, text] = await centers(pair);
        expect(Math.abs(icon - text)).toBeLessThan(1);
      }
      if (size === 14) {
        const row = await centers(heading.locator('strong, small > svg, small > span'));
        expect(Math.max(...row) - Math.min(...row)).toBeLessThan(1);
      }
      const meters = await centers(tray.locator('.companion-pet-usage-meter'));
      expect(Math.max(...meters) - Math.min(...meters)).toBeLessThan(1);
    }
  });
}
