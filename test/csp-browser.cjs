'use strict';
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const assert = require('node:assert/strict');
// Run with the test environment's Playwright + Chromium. All external requests are mocked.
const root = path.resolve(__dirname, '..');
(async () => {
  const server = http.createServer((req, res) => {
    const file = path.resolve(root, '.' + (new URL(req.url, 'http://localhost').pathname === '/' ? '/index.html' : new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(404); return res.end(); }
    try { res.setHeader('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.png') ? 'image/png' : 'image/jpeg'); res.end(fs.readFileSync(file)); }
    catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    let apiCalls = 0, forbiddenCalls = 0, youtubeCalls = 0;
    const redeemBodies = [];
    await context.route('https://**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === 'https://relay.gamepayactivate.com' && url.pathname === '/api/v2/status') {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        apiCalls++;
        const { cloneKey } = route.request().postDataJSON();
        const productName = { 'karina-ABCDEFGH':'ChatGPT Plus', 'karina-CLAUDE01':'Claude Pro', 'karina-OTHER001':'Other Product' }[cloneKey];
        return route.fulfill({ headers, json:{ ok:true, data:{ productName, status:'used', startDate:'2026-12-03', leftDays:23 } } });
      }
      if (url.origin === 'https://relay.gamepayactivate.com' && url.pathname === '/api/v2/check') {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        const { cloneKey } = route.request().postDataJSON();
        const category = ({ 'karina-PLUSUS01':'plus-us', 'karina-PLUSUS02':'plus-us', 'karina-OLDUSA01':'plus-us', 'karina-GOKEY001':'go', 'karina-OLDKEY01':undefined })[cloneKey];
        const dual = cloneKey === 'karina-PLUSUS01' || cloneKey === 'karina-PLUSUS02';
        const credentialKind = dual ? 'uid' : 'chatgpt_session';
        return route.fulfill({ headers, json:{ ok:true, data:{ state:'ok', status:'ready', credentialKind,
          ...(dual && { credentialKinds:['uid', 'chatgpt_session'] }),
          productName:category === 'go' ? 'ChatGPT Go' : 'ChatGPT Plus', category } } });
      }
      if (url.origin === 'https://relay.gamepayactivate.com' && url.pathname === '/api/v2/redeem') {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status:204, headers });
        redeemBodies.push(route.request().postDataJSON());
        return route.fulfill({ headers, json:{ ok:true, data:{ state:'success' } } });
      }
      if (url.origin === 'https://redeem.gamepayhub.shop' && url.pathname === '/api/v1/check') {
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status:204, headers });
        const { code } = route.request().postDataJSON();
        const platform = { 'LOCKED-GROK':'grok', 'LOCKED-GEMINI':'gemini', 'LOCKED-X':'x' }[code];
        return route.fulfill({ headers, json:{ code:0, data:{ status:0, platform } } });
      }
      if (url.hostname === 'www.youtube-nocookie.com') { youtubeCalls++; return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Mock video</title>' }); }
      forbiddenCalls++; return route.abort();
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.effectiveDirective));
    });
    const tabs = {
      home: ['#home', '#viewWelcome'],
      guide: ['#howto', '#viewGuide'],
      faq: ['#faq', '#faq'],
      pricing: ['#pricing', '#viewPricing'],
      billing: ['#billing', '#viewBilling'],
      checker: ['#checker', '#viewChecker'],
      redeem: ['#redeem', '#viewWarn'],
    };
    for (const [width, navigation] of [[320, '.bottom-nav'], [1280, '.nav .links']]) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto(origin + '/');
      const nav = page.locator(navigation);
      const home = nav.locator('[data-nav="home"]');
      const welcome = page.locator('#viewWelcome');
      const more = nav.locator('summary');
      const menu = nav.locator('.mobile-nav-menu');
      assert(await welcome.isVisible());
      assert.equal(await home.getAttribute('aria-current'), 'page');
      if (width <= 600) {
        assert.deepEqual(await nav.locator('[data-nav]:visible').evaluateAll(links =>
          links.map(link => link.dataset.nav)), ['home', 'pricing', 'redeem']);
        assert(await more.isVisible());
        assert(!(await menu.isVisible()));
        await more.press('Enter');
        assert(await menu.isVisible());
        await page.keyboard.press('Tab');
        assert(await menu.locator('[data-nav="guide"]').evaluate(link => link === document.activeElement));
        await page.keyboard.press('Escape');
        assert(!(await menu.isVisible()));
        assert(await more.evaluate(summary => summary === document.activeElement));
        await more.click();
        await page.locator('.nav .brand').click();
        assert(!(await menu.isVisible()));
      }
      await page.evaluate(() => window.scrollTo({ top:400, behavior:'instant' }));
      assert(await page.evaluate(() => scrollY > 0));
      await page.reload();
      await page.waitForFunction(() => scrollY === 0 && document.readyState === 'complete');
      for (const [name, [hash, view]] of Object.entries(tabs)) {
        const tab = nav.locator(`[data-nav="${name}"]`);
        if (width <= 600 && !(await tab.isVisible())) await more.click();
        const icon = tab.locator('svg use');
        assert.equal(await icon.getAttribute('href'), `#nav-${name}-icon`);
        assert(await icon.evaluate(use => use.getBBox().width > 0));
        await tab.click();
        await page.waitForURL(origin + '/' + hash);
        await page.locator(view).waitFor();
        assert.equal(await tab.getAttribute('aria-current'), 'page');
        if (width <= 600) assert(!(await menu.isVisible()));
        if (name === 'faq') await page.waitForFunction(() =>
          Math.abs(document.querySelector('#faq').getBoundingClientRect().top -
            document.querySelector('header.nav').getBoundingClientRect().bottom - 12) <= 2);
      }
      await home.click();
      await welcome.waitFor();
      await page.waitForFunction(() => scrollY === 0);
      assert.equal(await home.locator('svg').evaluate(svg => getComputedStyle(svg).animationName === 'none'), false);
      await page.emulateMedia({ reducedMotion:'reduce' });
      assert.equal(await home.locator('svg').evaluate(svg => getComputedStyle(svg).animationName), 'none');
      await page.emulateMedia({ reducedMotion:'no-preference' });
    }
    console.log('PASS: Home on entry and reload, all seven routes, mobile More and keyboard dismissal, and reduced motion');
    await page.goto(origin + '/#billing', { waitUntil: 'networkidle' });
    for (const locale of ['my', 'en', 'th', 'de', 'fr', 'ja', 'ko']) {
      await page.evaluate(value => { lang = value; applyLang(); }, locale);
      for (const width of [320, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        assert(await page.locator('#viewBilling').isVisible());
        const navigation = width <= 600 ? '.bottom-nav' : '.nav .links';
        assert(await page.locator(navigation).isVisible());
        if (width <= 600) await page.locator(navigation).locator('summary').click();
        assert(await page.locator(navigation).evaluate(el => [...el.querySelectorAll('a, summary')].every(node => {
          const b = node.getBoundingClientRect();
          return b.left >= 0 && b.right <= innerWidth + 1 && b.height >= 44 && node.textContent.trim().length > 0;
        })));
        if (width <= 600) await page.keyboard.press('Escape');
        assert(await page.locator('#viewBilling').evaluate(el => [...el.querySelectorAll('input,button,dd,h2')].every(node => { const b = node.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 1; })));
      }
    }
    assert.deepEqual(await page.evaluate(() => cspViolations), []);
    console.log('PASS: 7 languages / 5 viewport sizes; no normal CSP violations');
    await page.evaluate(() => { lang = 'en'; applyLang(); });
    await page.evaluate(() => navigator.clipboard.writeText('karina-ABCDEFGH'));
    await page.locator('[data-pair-paste="pairClone"]').click();
    await page.waitForFunction(() => document.querySelector('#pairClone').value === 'karina-ABCDEFGH');
    await page.locator('#pairStatusCheck').click();
    await page.waitForFunction(() => document.querySelector('#pairPublicProduct').textContent === 'ChatGPT Plus');
    const billingLogo = page.locator('#billingProductIcon img:visible');
    await page.waitForFunction(() => document.querySelector('#billingProductIcon img:not([hidden])')?.naturalWidth > 0);
    assert.equal(await billingLogo.getAttribute('src'), 'logos/chatgpt.png');
    assert.match(await page.locator('#pairPublicLeft').textContent(), /23/);
    for (const [code, product] of [['CLAUDE01', 'Claude Pro'], ['OTHER001', 'Other Product']]) {
      await page.locator('#pairClone').fill(`karina-${code}`);
      assert.equal(await billingLogo.count(), 0);
      assert(await page.locator('#billingProductIcon svg').isVisible());
      await page.locator('#pairStatusCheck').click();
      await page.waitForFunction(name => document.querySelector('#pairPublicProduct').textContent === name, product);
      if (code === 'CLAUDE01') assert.equal(await billingLogo.getAttribute('src'), 'logos/claude.png');
      else assert(await page.locator('#billingProductIcon svg').isVisible());
    }
    assert.equal(apiCalls, 3);
    console.log('PASS: Paste, billing days and product logos from mock relay status');
    await page.setViewportSize({ width:320, height:844 });
    await page.goto(origin + '/#products');
    const productToggle = page.locator('#homeChatgptTitle');
    const productCards = page.locator('#homeProductCategories');
    assert.equal(await productToggle.textContent(), 'ChatGPT');
    assert(!(await productCards.isVisible()));
    const closedHeight = (await page.locator('#products').boundingBox()).height;
    await productToggle.click();
    await productCards.waitFor();
    assert((await page.locator('#products').boundingBox()).height >= closedHeight * 2);
    assert(closedHeight <= 90);
    assert(await page.locator('#products .redeem-category').evaluateAll(cards => cards.every(card => {
      const bounds = card.getBoundingClientRect();
      return bounds.height >= 44 && bounds.height <= 90 && card.scrollWidth <= card.clientWidth + 1;
    })));
    assert.deepEqual(await page.locator('#products .redeem-category-title').allTextContents(), ['PLUS', 'GO', 'PRO']);
    assert(await page.locator('#products .redeem-category-title').evaluateAll(headings =>
      headings.every(heading => Number.parseFloat(getComputedStyle(heading).fontSize) <= 18)));
    assert.equal(await page.locator('#products [data-home-redeem-category]').count(), 7);
    const categorySurfaces = selector => page.locator(selector).evaluateAll(groups => groups.map(group => {
      const card = group.querySelector('.redeem-category');
      return [getComputedStyle(group).backgroundColor, getComputedStyle(group).backgroundImage,
        getComputedStyle(card).backgroundColor, getComputedStyle(card).backgroundImage,
        getComputedStyle(card).boxShadow, getComputedStyle(card, '::after').content];
    }));
    const blueSurfaces = await categorySurfaces('#products .redeem-category-group');
    assert.equal(await page.locator('#products').evaluate(panel => getComputedStyle(panel).backgroundColor), 'rgb(241, 247, 255)');
    assert(blueSurfaces.every(surface => surface.join('|') === 'rgb(234, 243, 255)|none|rgb(247, 251, 255)|none|none|none'));
    assert.deepEqual(await page.locator('#products [data-duration-months]').allTextContents(), Array(7).fill('1 Month'));
    const expectedPrices = new Map([
      ['plus-ph', '$16.60 each'], ['plus-us', '$18.50 each'], ['go-eg', '$4.60 each'], ['go-cl', '$4.80 each'],
      ['pro-100-cl', '$90.00 each'], ['pro-200-ph', '$150.00 each'], ['pro-500-cl', '$430.00 each']
    ]);
    for (const [product, price] of expectedPrices) {
      assert.equal(await page.locator(`[data-home-product="${product}"] .home-category-price`).textContent(), price);
    }
    const proCards = page.locator('#products [data-home-redeem-category="pro"]');
    assert.deepEqual(await proCards.locator('.redeem-category-name').allTextContents(), ['Pro 100', 'Pro 200', 'Pro 500']);
    assert.deepEqual(await proCards.locator('.redeem-category-country').allTextContents(), Array(3).fill('Philippines'));
    assert.deepEqual(await proCards.locator('.redeem-category-flag').allTextContents(), Array(3).fill('🇵🇭'));
    await page.setViewportSize({ width:768, height:844 });
    assert.equal(await productCards.evaluate(cards => getComputedStyle(cards).gridTemplateColumns.split(' ').length), 3);
    await page.setViewportSize({ width:320, height:844 });
    const usaCard = page.locator('[data-home-redeem-category="plus-us"]');
    assert.equal(await usaCard.locator('.redeem-category-name').textContent(), 'Chat GPT Plus');
    assert.equal(await usaCard.locator('.redeem-category-country').textContent(), 'USA');
    await productToggle.click();
    assert(!(await productCards.isVisible()));
    await productToggle.focus();
    await page.keyboard.press('Enter');
    await productCards.waitFor();
    await page.locator('[data-home-redeem-category="go-cl"]').click();
    await page.locator('#warningTitle').waitFor();
    assert(await page.locator('#viewWarn .wn').evaluate(warning => {
      const headerBottom = document.querySelector('header.nav').getBoundingClientRect().bottom;
      const heading = warning.querySelector('h2').getBoundingClientRect();
      const text = warning.querySelector('.wn-sub').getBoundingClientRect();
      return warning.getBoundingClientRect().top - headerBottom <= 12 &&
        heading.top - headerBottom <= 60 && text.top - heading.bottom <= 10;
    }));
    await page.locator('#wnChk').check();
    await page.locator('#wnGo').click();
    await page.locator('#redeemCategoryLabel').waitFor();
    await page.waitForFunction(() => {
      const headerBottom = document.querySelector('header.nav').getBoundingClientRect().bottom;
      const tabs = document.querySelector('#viewRedeem .logorow').getBoundingClientRect();
      const form = document.querySelector('#redeem').getBoundingClientRect();
      const features = document.querySelector('#viewRedeem .feats').getBoundingClientRect();
      const order = document.querySelector('#oldTok').getBoundingClientRect();
      return tabs.top - headerBottom <= 12 && form.top - tabs.bottom <= 12 && features.top > order.bottom;
    });
    console.log('PASS: mobile warning and redemption form sit near the header');
    assert.equal(await page.locator('#redeemCategoryLabel').textContent(), 'Chat GPT GO · Chile');
    const readRedeemColors = () => page.locator('#redeem').evaluate(form => [
      getComputedStyle(form).backgroundColor,
      getComputedStyle(form).backgroundImage,
      getComputedStyle(form.querySelector('#btnCheck')).backgroundImage,
      getComputedStyle(form.querySelector('.steps .on')).backgroundColor
    ]);
    const initialColors = await readRedeemColors();
    assert.equal(initialColors[0], 'rgb(244, 251, 247)');
    assert(initialColors[2].includes('rgb(33, 107, 81)'));
    assert.equal(initialColors[3], 'rgb(36, 116, 90)');
    await page.evaluate(() => {
      window.redeemLogoNodes = [...document.querySelectorAll('#brandMark [data-brand-logo], #viewRedeem .logorow .lp img')];
    });
    const changeCategory = page.getByRole('button', { name:'Change category' });
    assert((await changeCategory.boundingBox()).height >= 44);
    assert.equal(await changeCategory.evaluate(button => getComputedStyle(button).color), 'rgb(255, 255, 255)');
    for (const service of ['grok', 'gemini', 'x']) {
      const tab = page.locator(`#viewRedeem .lp[data-p="${service}"]`);
      assert(await tab.isDisabled());
      assert.equal(await tab.locator('.lock-label').textContent(), 'Locked');
      assert.equal(await tab.locator('.lock-label').evaluate(label => getComputedStyle(label).backgroundColor), 'rgb(228, 241, 255)');
      assert((await tab.boundingBox()).x + (await tab.boundingBox()).width <= 320);
      await tab.dispatchEvent('click');
      assert.equal(await tab.getAttribute('aria-pressed'), 'false');
      assert.deepEqual(await readRedeemColors(), initialColors);
      await page.locator('#code').fill(`LOCKED-${service.toUpperCase()}`);
      await page.locator('#btnCheck').click();
      await page.waitForFunction(() => document.querySelector('#m1').textContent === 'This key type is not supported on this site.');
      assert(!(await page.locator('#s2').isVisible()));
    }
    const grokTab = page.locator('#viewRedeem .lp[data-p="grok"]');
    assert.deepEqual(await grokTab.evaluate(button => {
      const style = getComputedStyle(button);
      return [style.backgroundColor, style.color, style.opacity];
    }), ['rgb(32, 34, 39)', 'rgb(255, 255, 255)', '1']);
    assert.equal(await page.locator('#redeem').evaluate(panel => {
      const before = panel.dataset.theme;
      panel.dataset.theme = 'grok';
      const color = getComputedStyle(panel.querySelector('#s1 h2')).color;
      panel.dataset.theme = before;
      return color;
    }), 'rgb(245, 245, 245)');
    await page.evaluate(() => { lang = 'my'; applyLang(); });
    assert.equal(await grokTab.locator('.lock-label').textContent(), 'ပိတ်ထား');
    await page.evaluate(() => { lang = 'en'; applyLang(); });
    for (const service of ['claude', 'chatgpt']) {
      const tab = page.locator(`#viewRedeem .lp[data-p="${service}"]`);
      await tab.click();
      assert.equal(await tab.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#brandMark [data-brand-logo]:visible').count(), 1);
      assert.equal(await page.locator('#brandMark [data-brand-logo]:visible').getAttribute('data-brand-logo'), service);
      const colors = await readRedeemColors();
      if (service === 'claude') {
        assert.equal(colors[0], 'rgb(251, 246, 238)');
        assert(colors[2].includes('rgb(207, 106, 69)'));
      } else {
        assert.deepEqual(colors, initialColors);
      }
      assert(await page.evaluate(() => window.redeemLogoNodes.every(node => node.isConnected)));
    }
    await page.locator('[data-redeem-category="go-eg"]').click();
    assert.deepEqual(await readRedeemColors(), initialColors);
    await page.locator('#redeemChangeCategory').click();
    await page.locator('#redeemCategories').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'redeemCategoryTitle');
    await page.mouse.move(0, 0);
    const greenSurfaces = await categorySurfaces('#redeemCategories .redeem-category-group');
    for (const surface of greenSurfaces) {
      assert.deepEqual(surface.slice(0, 5), ['rgba(0, 0, 0, 0)', 'none', 'rgb(227, 243, 233)', 'none', 'none']);
    }
    assert(!(await page.locator('#code').isVisible()));
    const redeemRows = page.locator('#redeemCategories [data-redeem-category]');
    assert.equal(await redeemRows.count(), 5);
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height:844 });
      assert(await redeemRows.evaluateAll(rows => {
        const boxes = rows.map(row => row.getBoundingClientRect());
        return boxes.every((box, i) => box.height >= 44 && (i === 0 || box.top >= boxes[i - 1].bottom));
      }));
      assert(await redeemRows.evaluateAll(rows => rows.every(row => getComputedStyle(row).borderRadius === '999px')));
      assert((await page.locator('#redeemCategories').boundingBox()).height <= 320);
    }
    await page.setViewportSize({ width:320, height:844 });
    const proRow = page.locator('#redeemCategories [data-redeem-category="pro"]');
    assert.equal(await proRow.locator('.redeem-category-country').textContent(), 'Philippines');
    assert.equal(await proRow.locator('.redeem-category-flag').textContent(), '🇵🇭');
    await page.locator('[data-redeem-category="plus-ph"]').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'redeemKeyTitle');
    assert(await page.locator('#code').isVisible());
    await page.locator('#code').fill('karina-PLUSUS01');
    await page.locator('#btnCheck').click();
    await page.locator('#redeemSwitchCategory').waitFor();
    assert(!(await page.locator('#s2').isVisible()));
    await page.locator('#redeemSwitchCategory').click();
    assert.equal(await page.locator('#code').inputValue(), 'karina-PLUSUS01');
    assert.equal(await page.locator('#redeemCategoryLabel').textContent(), 'Chat GPT Plus · USA');
    await page.locator('#btnCheck').click();
    await page.locator('#s2').waitFor();
    assert(await page.locator('#uidGuide').isVisible());
    assert.deepEqual(await page.locator('#uidGuide code').allTextContents(), ['"account":{"id":"', '"planType"']);
    assert(await page.getByLabel('ChatGPT Account ID (UID)', { exact:true }).isVisible());
    assert(!(await page.locator('#credArea').isVisible()));
    const methods = page.locator('#plusUsMethods');
    assert(await methods.getByRole('radio', { name:'UID', exact:true }).isChecked());
    await page.locator('#consent').check();
    await page.locator('#credInput').fill('{"accessToken":"fake-session"}');
    await page.locator('#btnRedeem').click();
    assert.equal(redeemBodies.length, 0);
    const uid = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    await page.locator('#credInput').fill(uid.toUpperCase());
    await page.locator('#btnRedeem').click();
    await page.locator('#s3').waitFor();
    assert.deepEqual(redeemBodies, [{ cloneKey:'karina-PLUSUS01', credential:uid, consent:true }]);
    await page.reload();
    await page.locator('[data-redeem-category="plus-us"]').click();
    await page.locator('#code').fill('karina-PLUSUS02');
    await page.locator('#btnCheck').click();
    await methods.waitFor();
    await page.locator('#credInput').fill(uid);
    await page.locator('#consent').check();
    await methods.getByText('Session', { exact:true }).click();
    assert(await page.locator('#credArea').isVisible());
    assert(!(await page.locator('#uidGuide').isVisible()));
    assert(await page.locator('#plusUsGmailHint').isVisible());
    assert(!(await page.locator('#consent').isChecked()));
    assert.equal(await page.locator('#credInput').inputValue(), '');
    const session = { accessToken:'fake-session', user:{ email:'owner@example.invalid' }, account:{ id:uid } };
    await page.locator('#credArea').fill(JSON.stringify(session));
    await page.locator('#consent').check();
    await page.locator('#btnRedeem').click();
    await page.locator('#s3').waitFor();
    assert.deepEqual(redeemBodies[1], { cloneKey:'karina-PLUSUS02', credential:session, consent:true });
    await page.reload();
    await page.locator('[data-redeem-category="plus-us"]').click();
    await page.locator('#code').fill('karina-OLDUSA01');
    await page.locator('#btnCheck').click();
    await page.locator('#s2').waitFor();
    assert(await page.locator('#credArea').isVisible());
    assert(!(await methods.isVisible()));
    for (const category of ['go-eg', 'go-cl', 'plus-ph']) {
      await page.reload();
      await page.locator(`[data-redeem-category="${category}"]`).click();
      await page.locator('#code').fill(category === 'plus-ph' ? 'karina-OLDKEY01' : 'karina-GOKEY001');
      await page.locator('#btnCheck').click();
      await page.locator('#s2').waitFor();
      assert(await page.locator('#credArea').isVisible());
      assert(!(await page.locator('#uidGuide').isVisible()));
    }
    await page.goto(origin + '/#products');
    await productToggle.click();
    await page.locator('[data-home-product="pro-500-cl"]').click();
    await page.locator('#redeemCategoryLabel').waitFor();
    assert.equal(await page.locator('#redeemCategoryLabel').textContent(), 'Chat GPT Pro · Philippines');
    assert(await page.locator('#code').isVisible());
    await page.goto(origin + '/#howto');
    const tutorialIcon = page.locator('#viewGuide [data-vid="chatgpt"] .gplay');
    await tutorialIcon.waitFor();
    assert.equal(await tutorialIcon.evaluate(icon => getComputedStyle(icon).backgroundColor), 'rgb(231, 245, 236)');
    const tutorialTab = page.locator('#viewGuide .glogorow [data-g="chatgpt"]');
    assert((await tutorialTab.evaluate(tab => getComputedStyle(tab).backgroundImage)).includes('rgb(231, 245, 236)'));
    assert.equal(await tutorialTab.evaluate(tab => getComputedStyle(tab).outlineColor), 'rgb(36, 116, 90)');
    await page.goto(origin + '/#billing');
    console.log('PASS: category gating, Plus mismatch recovery, both Go cards and older relay compatibility');

    await page.goto(origin + '/#pricing');
    await page.evaluate(() => { lang = 'en'; applyLang(); });
    const cards = page.locator('#pricingPlans .pricing-plan');
    const prices = cards.locator('.pricing-plan-price');
    assert.equal(await cards.locator('.pricing-voucher-art').count(), 7);
    assert.deepEqual(await cards.locator('.pricing-voucher-label [data-i]').allTextContents(), Array(7).fill('Gift card'));
    assert.deepEqual(await page.locator('#pricingCurrencies label > span').allTextContents(), ['$USD', '€EUR', '£GBP', 'KsMMK', '฿THB', '¥CNY']);
    assert.deepEqual(await cards.locator('h3').allTextContents(), [
      'ChatGPT Plus', 'ChatGPT Plus', 'ChatGPT Go', 'ChatGPT Go', 'ChatGPT Pro 100', 'ChatGPT Pro 200', 'ChatGPT Pro 500'
    ]);
    assert.deepEqual(await cards.locator('[data-duration-months]').allTextContents(), Array(7).fill('1 Month'));
    assert.deepEqual(await prices.allTextContents(), ['$16.60', '$18.50', '$4.60', '$4.80', '$90.00', '$150.00', '$430.00']);
    for (const [code, firstPrice] of [['EUR','€15.29'], ['GBP','£12.76'], ['MMK','MMK 87,980'], ['THB','THB 562.24'], ['CNY','CN¥110.76'], ['USD','$16.60']]) {
      await page.locator('#pricingCurrencies label', { hasText:code }).click();
      assert(await page.getByRole('radio', { name:code, exact:true }).isChecked());
      assert.equal(await prices.first().textContent(), firstPrice);
    }
    await page.locator('#pricingCurrencies label', { hasText:'MMK' }).click();
    assert.match(await page.locator('#pricingRate').textContent(), /1 USD = 5,300 MMK/);
    assert.deepEqual(await prices.allTextContents(), ['87,980','98,050','24,380','25,440','477,000','795,000','2,279,000'].map(amount => 'MMK '+amount));
    await page.reload();
    assert(await page.getByRole('radio', { name:'MMK', exact:true }).isChecked());
    for (const locale of ['my', 'en', 'th', 'de', 'fr', 'ja', 'ko']) {
      await page.evaluate(value => { lang = value; applyLang(); }, locale);
      for (const width of [320, 768]) {
        await page.setViewportSize({ width, height:900 });
        assert.equal(await page.locator('#pricingPlans').evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length), width === 320 ? 2 : 3);
        assert(await page.locator('#viewPricing').evaluate(panel =>
          [...panel.querySelectorAll('.pricing-plan, .pricing-plan-price, .pricing-voucher-label, .pricing-currency-grid label')].every(el => {
            const box = el.getBoundingClientRect();
            return box.left >= 0 && box.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
          })));
      }
    }
    console.log('PASS: 7 plans, 6 instant currencies, saved preference, and responsive pricing in 7 languages');

    await page.goto(origin + '/#faq');
    await page.evaluate(() => { lang = 'en'; applyLang(); });
    const lockedFaq = page.locator('#faqLockedServices');
    await lockedFaq.locator('summary').click();
    assert(await lockedFaq.locator('p').isVisible());
    assert.deepEqual(await lockedFaq.locator('li').allTextContents(), ['Grok', 'X', 'Gemini']);
    await page.waitForFunction(() => [...document.querySelectorAll('#faqLockedServices img')]
      .filter(img => img.complete && img.naturalWidth > 0).length === 3);
    for (const locale of ['en', 'my', 'th', 'de', 'fr', 'ja', 'ko']) {
      await page.evaluate(value => { lang = value; applyLang(); }, locale);
      assert.match(await lockedFaq.locator('summary').textContent(), /Grok.*X.*Gemini/);
      assert.match(await lockedFaq.locator('p').textContent(), /Volume One[\s\S]+Grokbot[\s\S]+Cursor[\s\S]+Volume Two/);
    }
    console.log('PASS: locked-services FAQ, three logos, and Volume One/Two copy in 7 languages');
    await page.goto(origin + '/#billing');

    await page.evaluate(() => {
      const normal = document.createElement('img'); normal.id = 'missing-normal-logo'; normal.src = '/logos/no-such-normal.png'; document.body.append(normal);
      const gemini = document.createElement('img'); gemini.dataset.logoFallback = 'gemini'; gemini.src = '/logos/no-such-gemini.png';
      const holder = document.createElement('div'); holder.id = 'missing-gemini-logo'; holder.append(gemini); document.body.append(holder);
    });
    await page.waitForFunction(() => !document.querySelector('#missing-normal-logo') && document.querySelector('#missing-gemini-logo i')?.textContent === 'G');
    assert.deepEqual(await page.evaluate(() => cspViolations), []);
    console.log('PASS: dynamic logo fallbacks work without inline event handlers');
    const videoLoaded = page.waitForEvent('requestfinished', { predicate: req => req.url().includes('youtube-nocookie.com') });
    await page.evaluate(() => {
      const frame = document.createElement('iframe'); frame.src = 'https://www.youtube-nocookie.com/embed/FAKEVIDEO01'; document.body.append(frame);
    });
    await videoLoaded;
    assert.equal(youtubeCalls, 1);
    assert.deepEqual(await page.evaluate(() => cspViolations), []);
    console.log('PASS: approved video frame origin remains allowed (mock only)');
    await page.evaluate(async () => {
      const script = document.createElement('script'); script.textContent = 'window.injectedScriptRan = true'; document.body.append(script);
      const button = document.createElement('button'); button.setAttribute('onclick', 'window.injectedHandlerRan = true'); document.body.append(button); button.click();
      const external = document.createElement('script'); external.src = 'https://blocked.example.invalid/evil.js'; document.body.append(external);
      const base = document.createElement('base'); base.href = 'https://blocked.example.invalid/'; document.head.append(base);
      const image = document.createElement('img'); image.src = 'https://blocked.example.invalid/leak.png'; document.body.append(image);
      try { await fetch('https://blocked.example.invalid/leak', { method: 'POST', body: 'FAKE-ONLY-DATA' }); } catch {}
    });
    await page.waitForFunction(() => ['script-src-elem', 'script-src-attr', 'base-uri', 'img-src', 'connect-src'].every(rule => cspViolations.includes(rule)));
    assert.equal(await page.evaluate(() => !!window.injectedScriptRan || !!window.injectedHandlerRan), false);
    assert.equal(await page.evaluate(() => document.baseURI), origin + '/#billing');
    assert.equal(forbiddenCalls, 0);
    assert.deepEqual(errors, []);
    console.log('PASS: injected scripts/handlers, unapproved network/image and base URL changes blocked before network');
    await context.close();
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
