// OunceTube's own settings, among the others in the list. The app itself keeps
// them (src/loader/settings.cc there); this only shows them and sends changes.
import { showModal, showToast, buttonItem, overlayPanelItemListRenderer } from './ytUI.js';
import { optionShow } from './settings.js';
import resolveCommand from '../resolveCommand.js';

const SERVICE = 'com.nyathea.ouncetube.Settings';
let service = null;

// Sends a change, or asks with '?', and returns all values by name.
function send(message) {
    if (!service) service = window.H5vccPlatformService.open(SERVICE, () => {});
    const data = new Uint8Array(message.length);
    for (let i = 0; i < message.length; i++) data[i] = message.charCodeAt(i);
    const answer = String.fromCharCode.apply(null, new Uint8Array(service.send(data.buffer)));
    const values = {};
    for (const line of answer.split('\n')) {
        const equals = line.indexOf('=');
        if (equals > 0) values[line.slice(0, equals)] = line.slice(equals + 1);
    }
    return values;
}

// null outside of OunceTube.
export function ounceTubeValues() {
    try { return window.H5vccPlatformService.has(SERVICE) ? send('?') : null; } catch (e) { console.error('OunceTube settings:', e); return null; }
}

const SETTINGS = {
    max_quality_docked: {
        title: 'Highest quality (Docked Only)', icon: 'VIDEO_QUALITY', subtitle: 'Handheld always has up to 1080p',
        choices: [['2160', '4K'], ['1440', '1440p'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']]
    },
    sound_delay: {
        title: 'Sound delay', icon: 'TIMER', subtitle: 'Shows the video later, for headphones or a TV whose sound is late',
        choices: [0, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500].map(ms => [String(ms), ms ? `${ms} ms` : 'None'])
    },
    '120hz': { title: '120 Hz', icon: 'SLOW_MOTION_VIDEO', subtitle: 'Smoother menus. Needs a restart', restart: true },
    jit: { title: 'JIT', icon: 'SPEEDOMETER', subtitle: 'Needs a restart', restart: true }
};

// The row of a setting in the page that optionShow() draws from `page`. One
// without choices is a checkbox.
export function ounceTubeRow(id, index, values, page) {
    const setting = SETTINGS[id], value = values[id];
    const choice = setting.choices && setting.choices.find(choice => choice[0] === value);
    const parameters = { id, index, page };
    if (!setting.choices) parameters.value = value === 'on' ? 'off' : 'on';
    return buttonItem(
        { title: setting.title, subtitle: setting.choices ? choice && choice[1] : setting.subtitle },
        { icon: setting.icon, secondaryIcon: setting.choices ? 'CHEVRON_RIGHT' : value === 'on' ? 'CHECK_BOX' : 'CHECK_BOX_OUTLINE_BLANK' },
        [{ customAction: { action: 'OUNCETUBE', parameters } }]
    );
}

// Opens the choices of a setting, or, with a value, changes it and shows the
// page that it is in again.
export default function ounceTube({ id, index, page, value }) {
    const setting = SETTINGS[id];
    if (value === undefined) {
        const now = send('?')[id];
        const items = setting.choices.map(([value, title]) => buttonItem(
            { title },
            { secondaryIcon: value === now ? 'RADIO_BUTTON_CHECKED' : 'RADIO_BUTTON_UNCHECKED' },
            [{ customAction: { action: 'OUNCETUBE', parameters: { id, index, page, value } } }]
        ));
        return showModal({ title: setting.title, subtitle: setting.subtitle },
            overlayPanelItemListRenderer(items, Math.max(0, setting.choices.findIndex(choice => choice[0] === now))), `ouncetube-${id}`);
    }
    const saved = send(`${id}=${value}`).saved === '1';
    const event = document.createEvent('Event');
    event.initEvent('ouncetube-settings', false, false);
    window.dispatchEvent(event);  // The app's screen.js changes the video.
    if (setting.choices) resolveCommand({ signalAction: { signal: 'POPUP_BACK' } });
    optionShow(Object.assign({}, page, { selectedIndex: index }), true);
    if (!saved) showToast('OunceTube', 'Could not save this on the SD card. It counts until you exit');
    else if (setting.restart) showToast('OunceTube', 'Start OunceTube again to use this');
}
