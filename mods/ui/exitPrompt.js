// OunceTube asks before it closes. When + is pressed the app sends the yellow
// key of a remote and waits for "shown"; without that, as when the page does
// not work, it closes. See src/loader/exit.cc there.
import { showModal, buttonItem, overlayPanelItemListRenderer } from './ytUI.js';
import resolveCommand from '../resolveCommand.js';
import { backgroundLeave } from '../features/backgroundPlay.js';

const SERVICE = 'com.nyathea.ouncetube.Exit';
const KEY = 405;
const TITLE = 'Exit OunceTube?';
let service = null;
let held = false;  // YouTube sends each key event a second time.

function send(message) {
    const data = new Uint8Array(message.length);
    for (let i = 0; i < message.length; i++) data[i] = message.charCodeAt(i);
    service.send(data.buffer);
}

function works() {
    for (const key in window._yttv) {
        if (window._yttv[key]?.instance?.resolveCommand) return true;
    }
    return false;
}

function isOpen() {
    return Array.from(document.querySelectorAll('ytlr-overlay-panel-header-renderer')).some(header => header.textContent.includes(TITLE));
}

export function exitNow() {
    backgroundLeave();
    send('exit');
}

function onKey(event) {
    if (event.keyCode !== KEY) return;
    event.preventDefault();
    event.stopPropagation();
    const pressed = event.type === 'keydown' && !held;
    if (event.type !== 'keypress') held = event.type === 'keydown';
    if (!pressed || !works()) return;
    const back = { signalAction: { signal: 'POPUP_BACK' } };
    // + again is Cancel.
    if (isOpen()) {
        resolveCommand(back);
    } else {
        showModal(TITLE, overlayPanelItemListRenderer([
            buttonItem({ title: 'Exit' }, { icon: 'EXIT_TO_APP' }, [{ customAction: { action: 'OUNCETUBE_EXIT' } }]),
            buttonItem({ title: 'Cancel' }, { icon: 'CLOSE' }, [back])
        ], 0), 'ouncetube-exit');
    }
    send('shown');
}

try {
    if (window.H5vccPlatformService && window.H5vccPlatformService.has(SERVICE)) {
        service = window.H5vccPlatformService.open(SERVICE, () => {});
        for (const type of ['keydown', 'keypress', 'keyup']) document.addEventListener(type, onKey, true);
    }
} catch (e) {
    console.error('OunceTube exit:', e);
}
