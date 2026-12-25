// YouTube decides when it asks who is watching. TizenTube hid that by saving that
// it was shown a week from now, which would still count until then.
try {
    const KEY = 'yt.leanback.default::recurring_actions';
    const actions = JSON.parse(localStorage[KEY]), now = Date.now();
    let changed = false;
    for (const name of ['startup-screen-account-selector-with-guest', 'whos_watching_fullscreen_zero_accounts', 'startup-screen-signed-out-welcome-back']) {
        const action = actions.data.data[name];
        if (!action || !(action.lastFired > now)) continue;
        action.lastFired = now;
        changed = true;
    }
    if (changed) localStorage[KEY] = JSON.stringify(actions);
} catch (e) { /* On the first start nothing is stored yet. */ }
