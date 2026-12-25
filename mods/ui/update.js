// Tells when OunceTube has a new version, and installs it. The app itself asks
// GitHub, downloads and checks (src/loader/update.cc there); this only shows it.
import { showModal, showToast, buttonItem, overlayPanelItemListRenderer, overlayMessageRenderer, QrCodeRenderer } from './ytUI.js';
import qrImage from './qrImage.js';

const SERVICE = 'com.nyathea.ouncetube.Update';
const SKIPPED = 'ouncetube-skipped-update';
const MODAL = 'ouncetube-update';
const CHANGELOG = 'https://github.com/nyathea/ouncetube/releases/latest';
const BACK = { signalAction: { signal: 'POPUP_BACK' } };
let service = null;
let timer = null;
let asked = false;  // The user looks for an update, so also say that there is none.
let cancelled = false;

function send(message) {
    if (!service) service = window.H5vccPlatformService.open(SERVICE, () => {});
    const data = new Uint8Array(message.length);
    for (let i = 0; i < message.length; i++) data[i] = message.charCodeAt(i);
    const answer = new Uint8Array(service.send(data.buffer));
    let text = '';
    for (let i = 0; i < answer.length; i++) text += String.fromCharCode(answer[i]);
    return JSON.parse(decodeURIComponent(escape(text)));
}

function available() {
    try { return window.H5vccPlatformService.has(SERVICE); } catch (e) { return false; }
}

// The row in the settings, or null outside of OunceTube.
export function updateRow() {
    if (!available()) return null;
    return buttonItem({ title: 'Check for updates', subtitle: `This is OunceTube ${send('?').current}` },
        { icon: 'DOWN_ARROW', secondaryIcon: 'CHEVRON_RIGHT' }, [action('open')]);
}

function action(name) {
    return { customAction: { action: 'OUNCETUBE_UPDATE', parameters: name } };
}

function headers() {
    return Array.from(document.querySelectorAll('ytlr-overlay-panel-header-renderer')).map(header => header.textContent.trim());
}
function isOpen() {
    return headers().some(text => /^OunceTube [\d.]+ is |^Updating to |^Update failed/.test(text));
}

// Back closes each of these, and a download goes on.
function show(now, update) {
    let title, subtitle, items;
    if (now.state === 'available') {
        title = `OunceTube ${now.version} is out`;
        subtitle = `You have ${now.current}`;
        items = [
            buttonItem({ title: 'Update now' }, { icon: 'DOWN_ARROW' }, [action('install')]),
            buttonItem({ title: 'Skip this version' }, { icon: 'CLOSE' }, [action('skip'), BACK]),
            overlayMessageRenderer('Scan to see what is new:'),
            QrCodeRenderer(qrImage(CHANGELOG))
        ];
    } else if (now.state === 'downloading' || now.state === 'unpacking') {
        title = `Updating to ${now.version}`;
        subtitle = progress(now);
        items = [buttonItem({ title: 'Cancel' }, { icon: 'CLOSE' }, [action('cancel'), BACK])];
    } else if (now.state === 'ready') {
        title = `OunceTube ${now.version} is ready`;
        subtitle = 'It is installed when OunceTube closes';
        items = [buttonItem({ title: 'Restart now' }, { icon: 'EXIT_TO_APP' }, [action('restart')])];
    } else {
        title = 'Update failed';
        subtitle = `${now.error}. You still have ${now.current}`;
        items = [buttonItem({ title: 'Try again' }, { icon: 'DOWN_ARROW' }, [BACK, action(now.version ? 'install' : 'open')])];
    }
    showModal({ title, subtitle }, overlayPanelItemListRenderer(items, 0), MODAL, update);
}

function progress(now) {
    return `${now.state === 'downloading' ? 'Downloading' : 'Unpacking'}: ${now.percent}%`;
}

// The small one in the corner, while no window is open. It takes no buttons.
// Here a rem is an 80th of the screen's width.
let corner = null;
let cornerTimer = null;
function hideCorner() {
    clearTimeout(cornerTimer);
    if (corner) corner.remove();
    corner = null;
}
function showCorner(title, text, percent) {
    if (!corner) {
        const element = (parent, style) => {
            const child = document.createElement('div');
            for (const name in style) child.style[name] = style[name];
            parent.appendChild(child);
            return child;
        };
        corner = element(document.body, { position: 'absolute', zIndex: '9999', top: '1.5rem', right: '1.5rem', width: '17rem', padding: '0.8rem 1rem', borderRadius: '0.6rem', backgroundColor: 'rgba(33,33,33,0.95)', color: '#f1f1f1' });
        corner.lines = [element(corner, { fontSize: '1.1rem', lineHeight: '1.5rem' }), element(corner, { fontSize: '0.9rem', lineHeight: '1.3rem', color: '#aaa' })];
        corner.track = element(corner, { height: '0.2rem', marginTop: '0.5rem', backgroundColor: '#555' });
        corner.bar = element(corner.track, { height: '0.2rem', backgroundColor: '#f03' });
    }
    corner.lines[0].textContent = title;
    corner.lines[1].textContent = text;
    corner.track.style.display = percent === undefined ? 'none' : 'block';
    corner.bar.style.width = `${percent || 0}%`;
}
function endCorner(title, text) {
    showCorner(title, text);
    clearTimeout(cornerTimer);
    cornerTimer = setTimeout(hideCorner, 8000);
}

function watching() {
    return /^#\/(watch|shorts)/.test(location.hash);
}

function pageWorks() {
    for (const key in window._yttv) {
        if (window._yttv[key]?.instance?.resolveCommand) return true;
    }
    return false;
}

let last = null;
function follow() {
    if (timer) return;
    timer = setInterval(() => {
        try { step(); } catch (e) { console.error('OunceTube update:', e); stop(); }
    }, 500);
}
function stop() {
    clearInterval(timer);
    timer = null;
}

function step() {
    const now = send('?');
    const text = now.state + now.percent;
    if (now.state === 'checking' || !pageWorks()) return;
    if (cancelled && now.state === 'available') {
        asked = cancelled = false;
        hideCorner();
        return stop();
    }
    if (now.state === 'downloading' || now.state === 'unpacking') {
        if (cancelled || headers().length) hideCorner();
        else showCorner(`Updating to ${now.version}`, progress(now), now.percent);
        if (text !== last && isOpen()) show(now, true);
        last = text;
        return;
    }
    last = null;
    const inCorner = watching() && !isOpen();
    hideCorner();
    if (now.state === 'none') {
        if (asked) showToast('OunceTube', `${now.current} is the newest version`);
    } else if (now.state === 'available') {
        if (!asked) {
            if (now.shown || localStorage.getItem(SKIPPED) === now.version) return stop();
            if (watching()) return;  // Not over a video.
        }
        send('shown');
        show(now);
    } else if (now.state === 'ready') {
        if (inCorner) endCorner(`OunceTube ${now.version} is ready`, 'It is installed when you exit');
        else show(now, isOpen());
    } else if (now.state === 'error') {
        // Without a connection at the start nobody asked.
        if (asked && inCorner && now.version) endCorner('Update failed', now.error);
        else if (asked) show(now, isOpen());
    }
    asked = false;
    stop();
}

export default function ounceTubeUpdate(name) {
    if (name === 'skip') return localStorage.setItem(SKIPPED, send('?').version);
    if (name === 'cancel') {
        cancelled = true;
        return send('cancel');
    }
    if (name === 'restart') return send('restart');
    asked = true;
    if (name === 'install') {
        cancelled = false;
        show(send('install'), isOpen());
    } else {
        const now = send('?');
        if (now.state === 'downloading' || now.state === 'unpacking' || now.state === 'ready') show(now);
        else send('check');
    }
    follow();
}

// Once each time the app starts. The page can load more than once.
if (available()) {
    setTimeout(() => {
        try {
            if (send('?').state === 'idle') send('check');
            follow();
        } catch (e) { console.error('OunceTube update:', e); }
    }, 5000);
}
