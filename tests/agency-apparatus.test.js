'use strict'
/* Agency apparatus (console, snapshots, portal, bundles, one-invoice
   records) — jsdom end-to-end checks.
   Run: NODE_PATH=<dir-with-jsdom> node tests/agency-apparatus.test.js
   Covers: console drawn only from records, snapshot traceability, portal
   branding, bundle standing price, one-invoice totals, internal $0,
   owner-level visibility. */
const fs = require('fs')
const path = require('path')
const { JSDOM } = require('jsdom')

// --- shipped surface carries no outside vendor name ---
const shipped = fs.readFileSync(path.join(__dirname, '..', 'full', 'index.html'), 'utf8') +
  fs.readFileSync(path.join(__dirname, '..', 'full', 'michael-nav.js'), 'utf8')
const okFile = !/vendasta/i.test(shipped)
console.log((okFile ? 'ok' : 'FAIL') + ' - shipped surface carries no outside vendor name')

const html = fs.readFileSync(path.join(__dirname, '..', 'full', 'index.html'), 'utf8')
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://office.example.test/',
  beforeParse(window) {
    window.HTMLElement.prototype.scrollIntoView = function () {}
    window.scrollTo = function () {}
  }
})
const { window } = dom
const { document } = window
let pass = okFile ? 1 : 0, fail = okFile ? 0 : 1
const ok = (cond, name) => { if (cond) { pass++; console.log('ok -', name) } else { fail++; console.log('FAIL -', name) } }
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]

function signIn(email) {
  $('#email').value = email
  $('#pw').value = 'demo1234'
  $('#enter').click()
}

// --- sign in as Sam (owner) ---
signIn('sam@samacgroup.com')
ok(!!window.SMGO, 'SMGO hook exposed')
const { products, bundles, clients, invoices, siteRecords, consoleRowFor, snapshotLines, invoiceFor, bundleById, productById } = window.SMGO
ok(!!$('.consoleBtn'), 'owner home shows the CONSOLE button')
$('.consoleBtn').click()
ok($('h1').textContent === 'Console', 'console opens')
const rows = $$('.conRow')
ok(rows.length === 45, 'console lists all 45 businesses (got ' + rows.length + ')')
const rowFor = name => rows.find(r => r.textContent.includes(name))

// --- console draws only from records ---
const baby = rowFor('Baby Deals and Gear')
ok(!!baby, 'console row exists for a business with no records')
ok((baby.textContent.match(/Nothing recorded/g) || []).length >= 3, 'no-record business shows "Nothing recorded" for site, work and money')
ok(!/\$\d/.test(baby.textContent), 'no-record business row carries no invented money figure')
const champsRow = rowFor('Champions Home Care')
ok(champsRow.textContent.includes('Report in'), 'Champions row shows its filed report standing')
ok(champsRow.textContent.includes('3 open'), 'Champions row open-work count matches the work list (3 open)')
ok(champsRow.textContent.includes('$860'), 'Champions row money matches its recorded month-to-date profit ($860)')
ok(rowFor('SMECruise.com').textContent.includes('Live · smecruise.com'), 'recorded site standing shows on the console row')
const cr2 = consoleRowFor(2)
ok(cr2.site === 'Nothing recorded' && cr2.money === 'Nothing recorded' && cr2.work === 'Nothing recorded', 'consoleRowFor returns nothing-recorded across the board for an empty business')

// --- snapshot: every line traceable to a record ---
rowFor('Champions Home Care').click()
ok(!!$('.snapPanel'), 'snapshot page renders')
const snapLines = $$('.snapPanel .invLine')
ok(snapLines.length >= 7 && snapLines.every(l => !!l.querySelector('.snapSrc')), 'every snapshot line names its source record')
const snapText = $('.snapPanel').textContent
ok(snapText.includes('$1,332') && snapText.includes('$860'), 'snapshot money figures match the daily report record')
ok(snapText.includes('3 open of 4 tracked'), 'snapshot open-work line matches the work list')
ok(snapText.includes('Caregiver — Home Care Aide'), 'snapshot hiring line names the recorded job')
$('.back').click()
rowFor('Baby Deals and Gear').click()
const emptySnap = $('.snapPanel').textContent
ok(emptySnap.includes('Nothing recorded'), 'empty business snapshot says nothing recorded')
ok(!/\$\d/.test(emptySnap), 'empty business snapshot invents no money figure')
ok(snapshotLines(2).every(l => typeof l.from === 'string' && l.from.length > 0), 'snapshotLines always carries a source')
$('.back').click()

// --- bundle math: standing price rules ---
ok(bundleById(1).price === 77, 'Website + Assistant bundle stands at $77')
ok(productById(1).price + productById(2).price === 77, 'bundle components are the recorded product prices')
ok(Math.round(bundles[1].productIds.reduce((a, id) => a + productById(id).price, 0) * 100) / 100 === bundleById(2).price, 'Front Desk Bundle price equals its components')

// --- one-invoice records ---
const invCountBefore = invoices.length
const inv1 = invoiceFor(1, 'December 2026')
ok(inv1.total === 77 && inv1.lines.length === 1, 'outside client invoice gathers its bundle into one line at the standing price ($77)')
ok(inv1.lines[0].label.includes('Website + Assistant'), 'invoice line names the bundle')
ok(/no charge has been made/i.test(inv1.note), 'invoice record states plainly that no charge was made')
ok(invoiceFor(1, 'December 2026') === inv1 && invoices.length === invCountBefore + 1, 'one invoice per client per month — second call returns the standing record')
const invIn = invoiceFor(3, 'December 2026')
ok(invIn.total === 0 && invIn.lines.every(l => l.amount === 0), 'internal group business invoice stands at $0')
ok(invoiceFor(2, 'December 2026').total === 0 && invoiceFor(2, 'December 2026').lines.length === 0, 'client with no products gets an empty, honest invoice record')

// --- bundle creation through the form: entered price stands ---
$('#bd-name').value = 'Test Bundle'
$('#bd-price').value = '150'
$$('.bdProd').forEach(x => { if (['3', '5'].includes(x.value)) x.checked = true })
$('.bdSave').click()
const made = bundles[bundles.length - 1]
ok(bundles.length === 3 && made.name === 'Test Bundle' && made.price === 150, 'bundle form saves the entered standing price ($150), not the component sum ($128.99)')

// --- invoice record renders in the console ---
const block1 = $$('.clientBlock').find(b => b.dataset.client === '1')
ok(block1.textContent.includes('Invoice record — December 2026') && block1.textContent.includes('Total $77'), 'client block shows the prepared invoice record and its total')
const block3 = $$('.clientBlock').find(b => b.dataset.client === '3')
ok(block3.textContent.includes('$0 — internal to the Sam Mac Group'), 'internal client lines show the $0 group standing')

// --- record a website standing through the form ---
$('#site-biz').value = '6'
$('#site-url').value = 'cherry-picks.example.com'
$('#site-live').checked = true
$('.siteSave').click()
ok(siteRecords[6] && siteRecords[6].url === 'cherry-picks.example.com' && siteRecords[6].live === true, 'site standing form records the standing')
ok($$('.conRow').find(r => r.textContent.includes("Cherie's Cherry Picks")).textContent.includes('Live · cherry-picks.example.com'), 'console row picks up the recorded site standing')

// --- portal: Sam Mac Group branding, client snapshot + group shelf ---
block1.querySelector('.portalBtn').click()
const portalText = document.querySelector('main').textContent
ok(portalText.includes('Sam Mac Group'), 'portal carries Sam Mac Group branding')
ok(portalText.includes('EyeConic Moments Photo Booth'), 'portal is the client’s own doorway')
ok(portalText.includes('Website + Assistant'), 'portal snapshot shows the client’s recorded bundle')
ok(portalText.includes('Samo Simple'), 'portal shelf offers group products the client does not have')
ok(!/vendasta/i.test(portalText), 'portal names no outside vendor')
$('.back').click()
$$('.clientBlock').find(b => b.dataset.client === '3').querySelector('.portalBtn').click()
ok(document.querySelector('main').textContent.includes('$0 — internal to the Sam Mac Group'), 'internal client portal shows the $0 standing')
$('.back').click()

// --- Michael's office links to the console ---
$('.back').click() // console -> index
$('.boss').click()
ok(!!$('.consoleJump'), 'Michael’s office carries the console link')
$('.consoleJump').click()
ok($('h1').textContent === 'Console', 'console opens from Michael’s office')

// --- visibility: staff never see the apparatus ---
$('.exit').click()
signIn('champions@example.com')
ok(!$('.consoleBtn'), 'staff home has no CONSOLE button')
ok(!document.querySelector('main').textContent.includes('Billing records'), 'staff home shows no billing apparatus')
$('.exit').click()
signIn('cruises@example.com')
ok(!$('.consoleBtn'), 'second staff account also has no CONSOLE button')

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail ? 1 : 0)
