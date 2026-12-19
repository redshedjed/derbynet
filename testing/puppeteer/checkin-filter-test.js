// Exercises the search box and column filters on the check-in page, clicking a
// row to change a racer, and scanning a barcode into the search box.
//
// Adds its own racers, and deletes them afterwards.

const puppeteer = require('puppeteer');

var root = process.argv[2] || 'http://localhost/derbynet';
if (!root.startsWith('http://')) {
  root = 'http://' + root;
}
root = root.replace(/\/$/, '');

function check(actual, expected, what) {
  if (JSON.stringify(actual) != JSON.stringify(expected)) {
    throw new Error(what + ': expected ' + JSON.stringify(expected) +
                    ', got ' + JSON.stringify(actual));
  }
  console.log('      ok: ' + what);
}

async function main() {
  const browser = await puppeteer.launch();
  var page;
  const ids = [];
  const post = params => page.evaluate(async params => {
    const r = await fetch('action.php', {method: 'POST', body: new URLSearchParams(params)});
    return r.json();
  }, params);
  try {
    page = (await browser.pages())[0];
    await page.setViewport({width: 1280, height: 800});
    const errors = [];
    const edits = [];
    page.on('pageerror', e => errors.push(String(e.message || e)));
    page.on('dialog', d => d.accept());
    page.on('request', r => {
      if (r.method() == 'POST' && (r.postData() || '').includes('action=racer.edit')) {
        edits.push(r.postData());
      }
    });

    await page.goto(root + '/login.php');
    await Promise.all([page.waitForNavigation(),
                       page.evaluate(() => window.handle_login('Administrator', 'backstage'))]);
    await page.goto(root + '/checkin.php', {waitUntil: 'networkidle2'});
    const partitionid = await page.$eval('#main_tbody [data-partitionid]',
                                         td => td.getAttribute('data-partitionid'));
    for (const r of [['Zo\u00eb', 'Quillfeather', '9901', 'Blue Streak', 0],
                     ['Max', 'Quillfeather', '9902', 'Comet', 1],
                     ['Zoe', 'Xylander', '9903', 'Quillfeather Special', 0]]) {
      const added = await post({action: 'racer.add', firstname: r[0], lastname: r[1],
                                carno: r[2], carname: r[3], exclude: r[4], partitionid});
      ids.push(added['new-row'].racerid);
    }
    await page.goto(root + '/checkin.php', {waitUntil: 'networkidle2'});

    const total = await page.$$eval('#main_tbody tr', trs => trs.length);
    const shown = () => page.$$eval('#main_tbody tr', trs => trs.filter(tr => tr.offsetHeight > 0)
                                    .map(tr => tr.querySelector('.sort-car-number').textContent)
                                    .sort());
    const search = async text => {
      await page.$eval('#racer-search-text', el => { el.value = ''; });
      await page.type('#racer-search-text', text);
    };
    const filter = name => '.column-filter[data-filter="' + name + '"]';
    const clear = () => page.click('#clear-filters');

    console.log('   Search');
    await search('quillf');
    check(await shown(), ['9901', '9902', '9903'], 'search looks in names and car names');
    check(await page.$eval('#racer-count', el => el.textContent), '3 of ' + total + ' racers', 'count');
    await search('QUILLF zoe');
    check(await shown(), ['9901', '9903'], 'every word must match, ignoring case and accents');
    check(await page.$$eval('tr:not(.filtered-out) .found-racer', els => els.map(e => e.textContent).sort()),
          ['Quillf', 'Quillf', 'Zoe', 'Zo\u00eb'], 'matches are highlighted');
    await search('9902');
    check(await shown(), ['9902'], 'search by car number');
    await search('no such racer');
    check(await shown(), [], 'nothing matches');
    check(await page.$eval('#no-matching-racers', el => el.offsetHeight > 0), true, 'says nothing matches');

    console.log('   Column filters');
    await clear();
    check((await shown()).length, total, 'Clear shows everyone');
    check(await page.$eval('#clear-filters', el => getComputedStyle(el).visibility), 'hidden',
          'Clear hides when there is nothing to clear');
    await page.type(filter('lastname'), 'quillf');
    check(await shown(), ['9901', '9902'], 'last name filter looks only at last names');
    await page.type(filter('car'), '9901');
    check(await shown(), ['9901'], 'filters combine');
    await page.reload({waitUntil: 'networkidle2'});
    check(await shown(), ['9901'], 'filters survive a reload');
    await clear();
    await page.select(filter('photo'), 'both');
    check((await shown()).includes('9901'), false, 'photo filter');
    await clear();
    await page.select(filter('partition'), partitionid);
    check((await shown()).includes('9901'), true, 'partition filter');
    await clear();

    await search('quillf');
    await page.select(filter('passed'), 'no');
    check(await shown(), ['9901', '9902', '9903'], 'not passed');
    await (await page.$('#passed-' + ids[0])).evaluate(el => el.parentElement.click());
    await page.waitForFunction(() => $("#main_tbody tr").not('.filtered-out').length == 2,
                               {timeout: 5000});
    check(await shown(), ['9902', '9903'], 'a racer checked in leaves the not-passed list');
    check(await page.evaluate(() => g_modal_dialogs.length), 0, "a switch doesn't open the racer");
    await clear();

    console.log('   Changing a racer');
    await search('9902');
    await page.click('#lastname-' + ids[1]);
    await page.waitForFunction(() => document.activeElement.id == 'edit_firstname');
    check(await page.$eval('#edit_lastname', el => el.value), 'Quillfeather', 'clicking a row opens the racer');
    check(await page.$$eval('.edit-racer-buttons input', els => els.map(e => e.value)),
          ['Apply', 'Cancel', 'Delete Racer'], 'buttons');
    const gaps = await page.$$eval('.edit-racer-buttons input', els => {
      const b = els.map(e => e.getBoundingClientRect());
      return [Math.round(b[1].top - b[0].bottom), Math.round(b[2].top - b[1].bottom)];
    });
    check(gaps[0] > 0 && gaps[0] == gaps[1], true, 'buttons are evenly spaced');
    await page.$eval('#edit_carname', el => { el.value = 'Meteor'; });
    await page.click('.edit-racer-buttons input[type=submit]');
    await page.waitForFunction(id => $('#car-name-' + id).text() == 'Meteor', {}, ids[1]);
    check(edits.length == 1 && !edits[0].includes('exclude'), true, "changing a racer doesn't send eligibility");
    await page.reload({waitUntil: 'networkidle2'});
    check(await page.$eval('tr[data-racerid="' + ids[1] + '"]', el => el.classList.contains('exclude')), true,
          'an excluded racer stays excluded');

    console.log('   Barcode, with the racer filtered out');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.type('PWDid' + ids[2] + '.');
    await page.waitForFunction(id => !$('tr[data-racerid=' + id + ']').hasClass('filtered-out'), {}, ids[2]);
    check(await page.$eval('#racer-search-text', el => el.value), '', 'the scan shows the racer');

    check(errors, [], 'no page errors');
  } finally {
    for (const id of ids) {
      await post({action: 'racer.delete', racer: id});
    }
    await browser.close();
  }
}

main().catch(error => {
  console.log('CHECKIN FILTER TEST FAILURE: ' + error.message);
  process.exit(1);
});
