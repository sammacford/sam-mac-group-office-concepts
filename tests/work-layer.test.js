'use strict'
/* Work layer (Asana take) — jsdom end-to-end checks.
   Run: NODE_PATH=<dir-with-jsdom> node tests/work-layer.test.js
   Covers: item lifecycle, roll-up math, draft honesty rules, CEO override,
   vertical visibility. */
const fs = require('fs')
const path = require('path')
const { JSDOM } = require('jsdom')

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
let pass = 0, fail = 0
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
const { workItems, groupGoals, rollupFor, draftLines, todayISO, addDaysISO } = window.SMGO
const T = todayISO()

// --- seed sanity + roll-up math (Champions = biz 4) ---
const r4 = rollupFor(4, T)
ok(r4.dueWeek === 2, 'roll-up Champions due-this-week = 2 (got ' + r4.dueWeek + ')')
ok(r4.overdue === 1, 'roll-up Champions overdue = 1 (got ' + r4.overdue + ')')
ok(r4.blocked === 1, 'roll-up Champions blocked = 1 (got ' + r4.blocked + ')')
ok(r4.blockers.length === 1 && r4.blockers[0].includes('Ana Ruiz'), 'roll-up names who owns the block')
const r43 = rollupFor(43, T) // Tendwell
ok(r43.overdue === 1 && r43.dueWeek === 1, 'roll-up Tendwell overdue 1 / due-week 1 (got ' + r43.overdue + '/' + r43.dueWeek + ')')
ok(rollupFor(0, T).total === 0, 'business with no items rolls up empty')

// --- draft generation + honesty rules ---
const champs = { id: 4 }
const lines = draftLines(champs, T)
const joined = lines.map(l => l.text).join(' ')
ok(lines.some(l => l.text.startsWith('Finished yesterday:')), 'draft has finished-yesterday line')
ok(lines.some(l => l.text.startsWith('Due today:') && l.text.includes('James')), 'draft due-today line names the owner')
ok(lines.some(l => l.text.startsWith('Blocked:') && l.text.includes('waiting on Ana Ruiz')), 'draft blocked line names who it waits on')
ok(!/almost done/i.test(joined) && !/on track/i.test(joined), 'draft never says "almost done" or "on track"')
ok(lines.every(l => workItems.some(w => w.id === l.itemId)), 'every draft line points at a real work item')

// --- item lifecycle through the DOM (company page) ---
$$('.company').find(b => b.textContent.includes('Champions Home Care')).click()
ok(!!$('.wiRow'), 'company page renders work rows')
const todo = workItems.find(w => w.id === 2)
ok(todo.state === 'todo', 'seed item 2 starts To do')
const row2 = () => document.querySelector('#wi-2')
row2().querySelector('[data-state="doing"]').click()
ok(todo.state === 'doing', 'state button moves item to Doing')
row2().querySelector('[data-state="done"]').click()
ok(todo.state === 'done' && todo.doneDate === T, 'Done stamps today as the finish date')
row2().querySelector('[data-state="todo"]').click()
ok(todo.state === 'todo' && todo.doneDate === null, 'un-Done clears the finish date')

// --- add an item through the form ---
$('details summary').click?.()
document.querySelector('.filing') // filing exists; work form is in the work panel
const titleIn = $('#wi-title'), dueIn = $('#wi-due'), noteIn = $('#wi-note'), ownerIn = $('#wi-owner')
titleIn.value = 'Test item — ring the pharmacy'
dueIn.value = addDaysISO(T, 1)
ownerIn.value = 'James'
noteIn.value = 'Lifecycle test.'
$('.wiAdd').click()
const added = workItems[workItems.length - 1]
ok(added.title.includes('ring the pharmacy') && added.biz === 4 && added.state === 'todo' && added.dueDate === addDaysISO(T, 1), 'add-item form creates a tracked To do item')

// --- blocked: name who owns the block ---
const addedRow = () => document.querySelector('#wi-' + added.id)
addedRow().querySelector('[data-state="blocked"]').click()
ok(added.state === 'blocked', 'item can be set Blocked')
addedRow().querySelector('.wiBlockIn').value = 'Sam — pharmacy callback'
addedRow().querySelector('.wiBlockSave').click()
ok(added.blockedBy.includes('pharmacy callback'), 'block owner saved on the item')
ok(draftLines(champs, T).some(l => l.itemId === added.id && l.text.includes('waiting on Sam')), 'draft picks up the newly blocked item and its owner')

// --- draft lines link to their work item ---
ok($$('.draftLine').length >= 3, 'draft lines render as tappable lines')
const before = $$('.draftLine')[0].dataset.wi
$$('.draftLine')[0].click()
ok(document.querySelector('#wi-' + before).classList.contains('flash'), 'tapping a draft line highlights the work item under it')

// --- CEO override: words win, visually distinct, draft stays ---
$('#ceoNoteIn').value = 'We covered every visit today. I need Sam on the pharmacy callback in the morning.'
$('.ceoNoteSave').click()
const words = $('.ceoWords')
ok(!!words && words.textContent.includes('covered every visit'), 'CEO words render in their own block')
ok(words && words.compareDocumentPosition($('.box')) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'CEO words sit above the drafted report')
ok($$('.draftLine').length >= 3, 'draft still posts under the CEO words')
ok(document.body.textContent.includes('CEO’s words'), 'CEO block is labeled as the CEO’s words')

// --- regression: the original filing flow still files ---
$('.fileReport').click()
ok(document.querySelector('main').textContent.includes('Report filed.'), 'daily report filing still works after the work-layer changes')

// --- roll-up page ---
$('.back').click() // back to index
$('.workBtn').click()
const rollLines = $$('.rollLine')
ok(rollLines.length === 45, 'owner roll-up lists all 45 businesses (got ' + rollLines.length + ')')
const champsLine = rollLines.find(b => b.textContent.includes('Champions Home Care'))
ok(champsLine && champsLine.textContent.includes('Overdue: 1') && champsLine.textContent.includes('Block owned by:'), 'roll-up line shows overdue + block owner')
ok(groupGoals.length >= 1 && groupGoals.length <= 5, 'group goals capped at five (now ' + groupGoals.length + ')')
ok(document.querySelector('main').textContent.includes('Launch the Houston Party Cruise'), 'goal plain sentence renders')
ok(document.querySelector('main').textContent.includes('Wire the Facebook page connector'), 'item tied under its goal renders')

// --- vertical visibility: staff see only their own business ---
$('.exit').click()
signIn('champions@example.com')
$('.workBtn').click()
const staffLines = $$('.rollLine')
ok(staffLines.length === 1 && staffLines[0].textContent.includes('Champions Home Care'), 'staff roll-up shows only their own business')
ok(!document.querySelector('main').textContent.includes('Tendwell'), 'no cross-business leakage for staff')

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail ? 1 : 0)
