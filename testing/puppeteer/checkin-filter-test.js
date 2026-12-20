// Exercises the search box and Filters panel on the check-in page, clicking a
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
    // So the Filters panel is there at once, rather than sliding in
    await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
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
    // Ticks or unticks a choice in the Filters panel, as a user would
    const tick = async (name, value) => {
      await page.click('#filters-button');
      await page.$eval('#filters-panel [data-filter="' + name + '"] input[value="' + value + '"]',
                       el => el.closest('label').click());
      await page.click('#filters-show');
    };
    const chips = () => page.$$eval('.filter-chip', els => els.map(e => e.firstChild.data));
    const clear = () => page.evaluate(() => clear_search_and_filters());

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

    console.log('   Layout');
    await clear();
    const lined_up = await page.evaluate(() => {
      const lefts = cells => [...cells].map(c => {
        const r = document.createRange();
        r.selectNodeContents(c);
        return Math.round(c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft));
      });
      const th = document.querySelector('#main-checkin-table thead tr').children;
      const td = document.querySelector('#main_tbody tr').children;
      return th.length == td.length && JSON.stringify(lefts(th)) == JSON.stringify(lefts(td));
    });
    check(lined_up, true, 'headers line up with their columns');
    const box = await page.$eval('#racer-search', el => {
      const r = el.getBoundingClientRect();
      return (r.left + r.right) / 2;
    });
    check(Math.abs(box - 640) < 2, true, 'the search is centered');
    check(await page.$$eval('script[src^="js/"], link[href^="css/"]',
                            els => els.every(e => /\?v=\d+$/.test(e.src || e.href))), true,
          'scripts and stylesheets have versions');

    console.log('   Filters');
    check((await shown()).length, total, 'Clear shows everyone');
    check(await page.$eval('#clear-filters', el => el.offsetHeight), 0,
          'Clear all hides when there is nothing to clear');
    await tick('photo', 'both');
    check((await shown()).includes('9901'), false, 'photo filter');
    await tick('photo', 'no-head');
    check((await shown()).includes('9901'), true, 'two choices in a group: either will do');
    check((await chips()).length, 2, 'a chip for each');
    await page.reload({waitUntil: 'networkidle2'});
    check((await chips()).length, 2, 'filters survive a reload');
    await page.click('.filter-chip');
    check((await chips()).length, 1, 'clicking a chip removes it');
    await page.click('#clear-filters');
    check([(await shown()).length, (await chips()).length], [total, 0], 'Clear all');
    await tick('partition', partitionid);
    check((await shown()).includes('9901'), true, 'partition filter');
    await clear();

    await search('quillf');
    await tick('passed', 'no');
    check(await shown(), ['9901', '9902', '9903'], 'not passed');
    await (await page.$('#passed-' + ids[0])).evaluate(el => el.parentElement.click());
    await page.waitForFunction(() => $("#main_tbody tr").not('.filtered-out').length == 2,
                               {timeout: 5000});
    check(await shown(), ['9902', '9903'], 'a racer checked in leaves the not-passed list');
    check(await page.evaluate(() => g_modal_dialogs), ['#checked_in_modal'],
          "a switch shows how to mark the car, and doesn't open the racer");
    check(await page.$eval('#checked_in_modal h2', el => el.textContent), 'Checking in Zo\u00eb Quillfeather', 'the name');
    check(await page.$eval('#checked_in_number', el => el.textContent), '9901', 'the car number');
    await page.waitForFunction(() => document.activeElement.id == 'checked_in_ok');
    await page.click('#checked_in_ok');
    check(await page.evaluate(() => g_modal_dialogs.length), 0, 'OK closes it');
    await page.waitForSelector('#modal_background', {hidden: true});  // It fades
    const flip = () => page.$eval('#passed-' + ids[0], el => el.parentElement.click());
    await Promise.all([page.waitForResponse(r => r.url().endsWith('action.php')), flip()]);
    check(await page.evaluate(() => g_modal_dialogs.length), 0, 'nothing when undoing a check-in');
    await Promise.all([page.waitForResponse(r => r.url().endsWith('action.php')),
                       page.evaluate(id => { $('#passed-' + id).prop('checked', true).change(); }, ids[0])]);
    check(await page.evaluate(() => g_modal_dialogs.length), 0, 'nor when a photo checks them in');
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

    console.log('   Barcodes that check racers in');
    await page.evaluate(() => { g_action_on_barcode = 'checkin'; });
    for (const i of [1, 2]) {  // The second scan follows closing the first pop-up
      await page.keyboard.type('PWDid' + ids[i] + '.');
      await page.waitForFunction(number => g_modal_dialogs.length == 1 &&
                                 $('#checked_in_number').text() == number,
                                 {timeout: 5000}, ['9901', '9902', '9903'][i]);
      check(await page.$eval('#passed-' + ids[i], el => el.checked &&
                             el.parentElement.classList.contains('checked')), true,
            'scan ' + i + ' checks the racer in and shows how to mark the car');
      await page.waitForFunction(() => document.activeElement.id == 'checked_in_ok');
      await page.keyboard.press('Enter');
      check(await page.evaluate(() => g_modal_dialogs.length), 0, 'Enter closes it');
    }
    check(await page.$eval('#racer-search-text', el => el.value), '', 'the scans are gone from the search box');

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
