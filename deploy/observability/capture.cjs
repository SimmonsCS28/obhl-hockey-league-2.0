// Optional local evidence capture. Supply Playwright through NODE_PATH and start Vite first.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const out = path.resolve(process.argv[2] || 'capture')
fs.mkdirSync(out, { recursive: true })
const viewport = { width: 1440, height: 900 }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const dashboard = 'http://127.0.0.1:18230/d/'
const endpoint = '/api/v1/telemetry/interaction'
const query = 'http://127.0.0.1:18290/api/v1/query?query='
async function count() {
    const response = await fetch(query + encodeURIComponent('obhl_interactions_total{action="choose_league"}'))
    return Number((await response.json()).data.result[0].value[1])
}
async function pageFor(browser, record = true) {
    const context = await browser.newContext({ viewport, recordVideo: record ? { dir: out, size: viewport } : undefined })
    const page = await context.newPage()
    await page.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.hostname !== '127.0.0.1') return route.abort()
        // Render Home with empty synthetic league content. The click must hit the real gateway.
        if (url.port === '18217' && /^\/(api|games-api|stats-api)\//.test(url.pathname) && url.pathname !== endpoint) {
            const json = url.pathname.endsWith('/session-catalog') ? { leagues: [] } : []
            return route.fulfill({ json })
        }
        return route.continue()
    })
    return page
}
async function finish(page, name) {
    const video = page.video()
    await page.context().close()
    if (video) fs.renameSync(await video.path(), path.join(out, name + '.webm'))
}
async function main(browser) {
    if (process.argv[3] === '--alert') {
        const page = await pageFor(browser, false)
        await page.goto('http://127.0.0.1:18293/#/alerts')
        await page.getByText(/GatewayScrapeMissing/).first().waitFor()
        await page.screenshot({ path: path.join(out, 'alert.png') })
        await finish(page)
        return
    }
    const before = await count()
    const page = await pageFor(browser)
    await page.goto('http://127.0.0.1:18217/')
    const choose = page.getByRole('link', { name: 'Choose your league', exact: true }).first()
    const dismiss = page.getByRole('button', { name: /maybe later/i })
    await dismiss.click({ timeout: 5000 }).catch(() => {})
    await choose.hover()
    await wait(1200)
    await page.screenshot({ path: path.join(out, 'home.png') })
    const response = page.waitForResponse(r => r.url().endsWith(endpoint))
    await choose.click()
    const accepted = await response
    assert.equal(accepted.status(), 204)
    assert.equal(accepted.request().postData(), 'choose_league')
    const headers = await accepted.request().allHeaders()
    for (const key of ['cookie', 'authorization', 'referer']) assert.equal(headers[key], undefined)
    await wait(1000)
    await finish(page, 'home')
    for (let i = 0; i < 25 && await count() === before; i++) await wait(2000)
    assert.equal(await count(), before + 1)
    console.log('Real click accepted, no Cookie, Authorization or Referer. Scraped count', before, '→', before + 1)
    const charts = await pageFor(browser)
    for (const [uid, title] of [['interactions', 'Accepted clicks since gateway start'], ['gateway', 'JVM heap used']]) {
        await charts.goto(dashboard + uid + '?from=now-10m&to=now&kiosk')
        await charts.getByText(title, { exact: true }).first().waitFor()
        await wait(2300)
        console.log(uid, (await charts.locator('body').innerText()).slice(0, 450))
        await charts.screenshot({ path: path.join(out, uid + '.png') })
        await wait(1300)
    }
    await finish(charts, 'dashboards')
}
;(async () => {
    const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
    try { await main(browser) } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
