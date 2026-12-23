import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import type { LoungeDraft } from '../../../shared/lounge/types';

const shared = fileURLToPath(new URL('../../../shared/', import.meta.url)).replaceAll('\\', '/');

async function mountComposer(page: Page, mode: string) {
  const mobile = mode === 'mobile';
  const web = mode === 'web' || mobile;
  await page.goto(web ? 'http://127.0.0.1:1486/web/' : `/e2e/lounge-harness.html?mode=${mode}`);
  return page.evaluateHandle(async ({ base, shared, mobile }) => {
    const source = `${base}/@fs/${shared}`;
    const { default: React }: { default: typeof import('react') } = await import(`${base}/@id/react`);
    const { default: ReactDom }: { default: typeof import('react-dom/client') } = await import(`${base}/@id/react-dom/client`);
    const { LoungeComposer }: typeof import('../../../shared/lounge/LoungeComposer') =
      await import(`${source}lounge/LoungeComposer.tsx`);
    const { LoungeController }: typeof import('../../../shared/lounge/controller') =
      await import(`${source}lounge/controller.ts`);
    const { useLoungeDrafts }: typeof import('../../../shared/lounge/useLoungeDrafts') =
      await import(`${source}lounge/useLoungeDrafts.ts`);
    const { useMobileLounge }: typeof import('../../../shared/lounge/useMobileLounge') =
      await import(`${source}lounge/useMobileLounge.ts`);
    const { browserLoungeHistory }: typeof import('../../../shared/lounge/browserHistory') =
      await import(`${source}lounge/browserHistory.ts`);
    await import(`${source}lounge/lounge.css`);
    if (mobile) await import(`${source}lounge/mobile.css`);
    const controller = new LoungeController(undefined);
    const sender = { id: 'alice', account: 'alice@example.test' };
    const history = browserLoungeHistory(location.origin, sender.account);
    // An exclusive browser lock keeps a real IndexedDB write pending until the next keystrokes.
    const name = 'composer-history-write';
    let release: () => void;
    let cancel: AbortController;
    const hold = () => new Promise<void>(ready => {
      cancel = new AbortController();
      void navigator.locks.request(name, () => new Promise<void>(done => {
        release = done;
        ready();
      }));
    });
    const send = (draft: LoungeDraft) => navigator.locks.request(name, { signal: cancel.signal }, () =>
      history.save({ ...draft, type: 'message', id: crypto.randomUUID(), sender, sentAt: new Date().toISOString() }));
    const messages = async () => (await history.page({ query: '' })).messages.map(message => message.text);
    const useDraftState = mobile
      ? function useMobileDraft() { return useMobileLounge(controller, 'zh-CN').draftState; }
      : function useDesktopDraft() { return useLoungeDrafts(controller, controller.snapshot()); };
    function Composer() {
      const draftState = useDraftState();
      return React.createElement(LoungeComposer, { mobile, connected: true, draftState, send, onHistory: messages,
        cancelReply: () => draftState.change(current => ({ ...current, reply: undefined })) });
    }
    const host = document.createElement('section');
    host.className = mobile ? 'lounge-page lounge-mobile' : 'lounge-page';
    Object.assign(host.style, { position: 'fixed', inset: '0', zIndex: 10000 });
    document.body.appendChild(host);
    ReactDom.createRoot(host).render(React.createElement(Composer));
    return {
      hold, messages, finish: () => release(), abort: () => { cancel.abort(); release(); },
      pending: async () => (await navigator.locks.query()).pending?.filter(lock => lock.name === name).length,
    };
  }, { base: web ? '/web' : '', shared, mobile });
}

for (const mode of ['local', 'remote', 'web', 'mobile']) {
  const mobile = mode === 'mobile';
  test.describe(mode, () => {
    test.use({ hasTouch: mobile, isMobile: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1000, height: 700 } });
    test('keep the next draft while a lounge send is pending and recover from failure', async ({ page }) => {
      test.setTimeout(120_000);
      const writes = await mountComposer(page, mode);
      const composer = page.locator('.lounge-composer');
      const input = composer.locator('textarea');
      const send = composer.locator('.lounge-send');
      const error = composer.getByRole('alert');
      const submit = () => mobile ? send.tap() : input.press('Enter');
      const screenshot = (state: string) => composer.screenshot({
        path: `../../.codex-tmp/lounge-compose-${mode}-${state}.png`, animations: 'disabled',
      });
      await writes.evaluate(store => store.hold());
      await input.fill('第一行');
      await input.press(mobile ? 'Enter' : 'Shift+Enter');
      await expect(input).toHaveValue('第一行\n');
      expect(await writes.evaluate(store => store.pending())).toBe(0);
      await input.fill('收到了');
      await submit();
      if (!mobile) await page.keyboard.down('Enter');
      await expect(input).toHaveValue('');
      await page.keyboard.insertText('收到了');
      await expect(input).toHaveValue('收到了');
      await expect(send).toBeDisabled();
      await expect.poll(() => writes.evaluate(store => store.pending())).toBe(1);
      await screenshot('pending');
      await writes.evaluate(store => store.finish());
      await expect(send).toBeEnabled();
      if (!mobile) {
        // The OS can keep repeating Enter even after the previous write has finished.
        await page.keyboard.down('Enter');
        await page.keyboard.up('Enter');
      }
      await expect(input).toHaveValue('收到了');
      expect(await writes.evaluate(store => store.messages())).toEqual(['收到了']);
      await screenshot('accepted');

      await writes.evaluate(store => store.hold());
      await submit();
      await expect(input).toHaveValue('');
      await writes.evaluate(store => store.abort());
      await expect(error).toBeVisible();
      await expect(input).toHaveValue('收到了');
      await expect(send).toBeEnabled();
      await screenshot('failed');

      await writes.evaluate(store => store.hold());
      await submit();
      await page.keyboard.insertText('稍后见');
      await writes.evaluate(store => store.abort());
      await expect(error).toBeVisible();
      await expect(input).toHaveValue('稍后见');
      expect(await writes.evaluate(store => store.messages())).toEqual(['收到了']);
      const retry = error.getByRole('button', { name: '重试' });
      await expect(retry).toBeEnabled();
      await screenshot('retry');
      await writes.evaluate(store => store.hold());
      if (mobile) await retry.tap();
      else await retry.click();
      await expect(retry).toBeDisabled();
      await writes.evaluate(store => store.finish());
      await expect(error).toBeHidden();
      await expect(input).toHaveValue('稍后见');
      expect(await writes.evaluate(store => store.messages())).toEqual(['收到了', '收到了']);
    });
  });
}
