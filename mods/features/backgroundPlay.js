// Background play. The app tells its background player what plays here, so that
// the sound goes on while the app is suspended or closed. When it is back or opens
// again, this takes the video over from there. See src/loader/background.h there.
import resolveCommand from '../resolveCommand.js';
import { enablePip } from './pictureInPicture.js';

const SERVICE = 'com.nyathea.ouncetube.Background';
let service = null;
// {video, mini, loads, from, back, at, to}, until the video plays here. `loads`: for the mini player. `from`: what the
// page shows until then. `back`: the app was suspended, and not closed. `at`: where it was then, in milliseconds.
// `to`: where the last jump went.
let resuming = null;
let waiting = null;   // Videos of the page that would play now, but the background player is not there yet.
let ready = 0, jumps = 0, jumped = 0, landed = false, since = 0, loaded = 0;
let repeatOne = false, again = 0;
let lastPosition = 0, stood = 0;
const media = HTMLMediaElement.prototype, { play, pause } = media;
// The video starts as soon as it can. If the background player is not there yet, the
// sound of the video waits for it, and so does the picture. If it is past that, the
// video catches up, for which it plays without sound and as fast as it can. The
// app shows its picture only then (src/sb/video_decoder.cc there), so all of this is short.
const EARLY = 300, LATE = 2000;  // Milliseconds.
const OPENS = 4000;        // Until another video is there.
const LESS = 150;
// Until the video can play: after YouTube's answer, after this loaded it once more, after a jump, and after one
// before anything of the video was there.
const took = Object.assign({ answer: 700, load: 900, jump: 500, first: 500 }, JSON.parse(localStorage['ouncetube-took'] || '{}'));
let begun = null;          // {what, at}
const PATIENCE = 20000;
const known = {};     // {title, author, next}, where `next` is what YouTube plays after it, by the ID of a video.
let last = '', lastTime = 0, watched = 0;

// Returns the values of the answer by name.
function send(command, values) {
    let message = command + '\n';
    for (const name in values) message += `${name}=${String(values[name]).replace(/[\r\n]+/g, ' ')}\n`;
    const answer = new TextDecoder().decode(new Uint8Array(service.send(new TextEncoder().encode(message).buffer)));
    const result = {};
    for (const line of answer.split('\n')) {
        const equals = line.indexOf('=');
        if (equals > 0) result[line.slice(0, equals)] = line.slice(equals + 1);
    }
    return result;
}

export function backgroundStatus() {
    return service ? send('status') : {};
}

// Whether the app has started at a video, and not at the home page.
export function isResuming() {
    return resuming !== null;
}

function textOf(text) {
    return text?.simpleText || text?.runs?.map(run => run.text).join('') || '';
}

// Takes from YouTube's answers what belongs to a video.
export function backgroundRead(answer) {
    const video = service && answer.currentVideoEndpoint?.watchEndpoint?.videoId;
    if (!video) return;
    const { results, autoplay } = answer.contents.singleColumnWatchNextResults;
    const metadata = results?.results?.contents?.[0]?.itemSectionRenderer?.contents?.find(item => item.videoMetadataRenderer)?.videoMetadataRenderer;
    const endpoints = Object.values(autoplay?.autoplay?.sets?.[0]?.autoplayVideoRenderer || {}).map(value => value?.endpoint?.watchEndpoint?.videoId);
    known[video] = { title: textOf(metadata?.title), author: textOf(metadata?.owner?.videoOwnerRenderer?.title), next: endpoints.find(id => id) };
}

// YouTube's answer can say where a video starts, which counts more than what the page
// asked for: how far the account has watched it. It does not know about the background player.
export function backgroundStart(answer) {
    const { videoId, lengthSeconds } = answer.videoDetails;
    if (!resuming || videoId !== resuming.video) return;
    const { video, position, playing } = send('where');
    if (video !== videoId || !position) return;
    begun = { what: 'answer', at: Date.now() };
    const moves = playing === '1' && lengthSeconds * 1000 - position > 15000;
    answer.playerConfig.playbackStartConfig = Object.assign({}, answer.playerConfig.playbackStartConfig, { startSeconds: (Number(position) + (moves ? took.answer - LESS : 0)) / 1000 });
}

function listOf(video) {
    const queue = window.queuedVideos.videos.map(item => item.tileRenderer?.contentId || item.lockupViewModel?.contentId).filter(id => id);
    if (queue.includes(video)) return { list: queue.join(','), index: queue.indexOf(video), whole_list: 1 };
    const playlist = window.isPipPlaying ? null : location.hash.match(/[?&]list=([\w-]+)/);
    const next = known[video]?.next;
    return { list: next ? `${video},${next}` : video, index: 0, whole_list: 0, playlist: playlist ? playlist[1] : '' };
}

// The page opens the video some seconds after where the background player is, and it
// plays once that is about there. So the sound goes on without a gap.
function hold() {
    ready = jumps = jumped = loaded = 0;
    begun = null;
    since = Date.now();
    waiting = waiting || new Set();
    media.play = function () {
        if (!waiting) return play.call(this);
        waiting.add(this);
        this.dispatchEvent(new Event('play'));
    };
    media.pause = function () {
        if (waiting) waiting.delete(this);
        return pause.call(this);
    };
}

function release(plays = true) {
    const videos = waiting || [];
    waiting = null;
    media.play = play;
    media.pause = pause;
    if (plays) for (const video of videos) play.call(video);
}

// The user does not want what the background player has.
function giveUp() {
    resuming = null;
    release();
    send('stop');
}

// The app was suspended, and the background player has gone on with the sound.
function comeBack(video, player, at) {
    resuming = { video, mini: window.isPipPlaying, loads: window.isPipPlaying, back: true, at };
    jumps = 0;
    const { video: now, position, playing } = send('where');
    if (now === video && playing === '1' && Math.abs(at - Number(position)) < LATE) {  // Nobody has to see that it was away.
        take(video, player);
        return;
    }
    hold();
    const element = document.querySelector('video');
    waiting.add(element);
    // If it jumps now, it need not stop, for which YouTube would show its controls: neither sound nor picture go on.
    if (now === video && playing === '1' && position) follow(video, player);
    if (resuming && !jumps) pause.call(element);
}

function follow(video, player) {
    if (video === resuming.from) {  // Until the other one is there.
        if (Date.now() - since > PATIENCE) giveUp();
        return;
    }
    if (video !== resuming.video) {  // The user chose another one.
        giveUp();
        return;
    }
    if (Date.now() - since > PATIENCE) {  // It took too long.
        release();
        if (player.getPlayerState() === 1) take(video, player);
        return;
    }
    const element = document.querySelector('video');
    if (jumps) waiting.add(element);  // YouTube pauses it for a jump.
    const { video: now, position, playing } = send('where');
    // Not before a jump has ended: until then the sound is still the one from before.
    const canPlay = element.readyState >= 3 && !element.seeking && (!jumps || landed), moves = playing === '1';
    if (now && now !== video) {  // It has gone on to that one.
        resuming = { video: now, mini: resuming.mini, from: video, back: resuming.back };
        hold();
        resolveCommand({ watchEndpoint: { videoId: now, startTimeSeconds: Math.floor((Number(position || 0) + (moves ? OPENS : 0)) / 1000) } });
        return;
    }
    if (!now) {  // Somebody stopped it.
        take(video, player);
        return;
    }
    if (!waiting.has(element) || (resuming.loads && !window.isPipPlaying)) return;
    if (resuming.mini && !resuming.loads) {  // This loads the video once more.
        resuming.loads = true;
        const start = Math.floor(player.getCurrentTime());
        enablePip(() => {
            const { video: now, position, playing } = send('where');
            ready = loaded = 0;
            begun = { what: 'load', at: Date.now() };
            return now !== video || !position ? start : (Number(position) + (playing === '1' ? took.load - LESS : 0)) / 1000;
        });
        return;
    }
    const aim = what => Number(position) + (moves ? took[what] - LESS : 0);
    const jump = (what, more = 0) => {
        jumps++;
        jumped = Date.now();
        landed = false;
        begun = { what, at: jumped };
        resuming.to = aim(what) + more;
        player.seekTo(resuming.to / 1000, true);
    };
    if (!canPlay) {
        // The answer that says where an account has stopped watching can come another way than
        // through backgroundStart(). So look where it starts, before that is loaded.
        if (element.readyState > 0) loaded = loaded || Date.now();
        if (loaded && !jumps && !resuming.back && position && (element.seeking || Date.now() - loaded > 40) && Math.abs(element.currentTime * 1000 - aim('first')) > 1000) jump('first');
        // Some videos have a gap at the very place, and never get there.
        else if (jumps && jumps < 4 && Date.now() - jumped > 2500) jump('jump', 400);
        return;
    }
    if (!position) {  // Live. The app was behind after a while.
        if (resuming.back) player.seekTo(player.getDuration(), true);
        take(video, player);
        return;
    }
    // The page's clock went on while the app was suspended, but the video did not.
    const ahead = (resuming.back && !jumps ? resuming.at : player.getCurrentTime() * 1000) - Number(position);
    ready = ready || Date.now();
    if (begun) {
        took[begun.what] = Math.min(Date.now() - begun.at, 4000);
        localStorage['ouncetube-took'] = JSON.stringify(took);
        begun = null;
    }
    if (Date.now() - ready > 8000) {
        take(video, player);
    } else if (moves ? ahead < -LATE || ahead > took.jump + 1500 : Math.abs(ahead) > 1000) {
        if (jumps > 2) take(video, player);
        else jump('jump');
    } else if (!moves || ahead < EARLY) {
        take(video, player);
    }
}

// From here on the video plays. Its sound is heard from where the background player and it are at the same place.
function take(video, player) {
    const { back, to } = resuming;
    const time = player.getCurrentTime() * 1000, at = jumps && Math.abs(time - to) < 500 ? to : time;
    resuming = null;
    const { video: now, position, repeat, playing, joined } = send('take', { video, at: Math.floor(at), stayed: back && !jumps ? 1 : 0 });
    const pauses = back && playing === '0';
    release(!pauses);
    if (pauses) player.pauseVideo();
    if (repeat) repeatOne = repeat === '1';
    if (now !== video || !position || joined === '1') return;
    const seconds = Number(position) / 1000;
    if (Math.abs(player.getCurrentTime() - seconds) < 1.5) return;
    // Not while it starts: it would load for ever.
    const jump = () => {
        if (player.getVideoData().video_id !== video) return;
        if (pauses || player.getPlayerState() === 1) player.seekTo(seconds, true);
        else setTimeout(jump, 100);
    };
    jump();
}

function key(code) {
    for (const type of ['keydown', 'keyup']) {
        const event = document.createEvent('Event');
        event.initEvent(type, true, true);
        event.keyCode = event.which = code;
        (document.activeElement || document.body).dispatchEvent(event);
    }
}

// Not always of the <video>: there the next video can follow in the time of the
// one before. But after a jump close to the end, the player's time for the next
// one stands still.
function timeOf(player, state) {
    const time = player.getCurrentTime();
    if (time !== lastPosition || state !== 1) stood = Date.now();
    lastPosition = time;
    return time < 1 && Date.now() - stood > 1500 ? document.querySelector('video').currentTime : time;
}

// Before the end, as YouTube goes on to the next video there.
function repeat(video, player) {
    const rest = (player.getDuration() - player.getCurrentTime()) * 1000 / (player.getPlaybackRate() || 1);
    if (again || player.getVideoData().isLive || !(rest < 1000)) return;
    again = setTimeout(() => {
        again = 0;
        if (repeatOne && player.getVideoData().video_id === video) player.seekTo(0, true);
    }, Math.max(rest - 250, 0));
}

// What the overlay wants while the app is open.
function perform(action, value, player) {
    if (action === 2) player.playVideo();
    else if (action === 3) player.pauseVideo();
    else if (action === 4) key(176);
    else if (action === 5) key(177);
    else if (action === 6) player.seekTo(value / 1000, true);
    else if (action === 7) repeatOne = value === 1;
    lastTime = Date.now() - 600;  // Tell how it went soon, but not before it went.
}

function update() {
    const player = document.querySelector('.html5-video-player');
    const isWatching = window.isPipPlaying || location.hash.indexOf('#/watch') === 0;
    const data = isWatching && player?.getVideoData ? player.getVideoData() : null;
    const video = data?.video_id;
    const now = Date.now();
    if (!video) {
        // The user has left the video before it was there.
        if (resuming && !isWatching && !resuming.loads && !resuming.from && watched && now - watched > 1000) giveUp();
        // The mini player opens and closes with a moment of nothing.
        if (!resuming && last && now - watched > 3000) {
            last = '';
            send('none');
        }
        return;
    }
    watched = now;
    if (resuming) {
        follow(video, player);
        return;
    }
    const { action, value, moved, at } = send('action');
    if (moved) {
        comeBack(video, player, Number(at));
        return;
    }
    if (action) {
        perform(Number(action), Number(value), player);
        return;
    }
    const state = player.getPlayerState();
    if (repeatOne && state === 1) repeat(video, player);
    const values = Object.assign({
        video, title: known[video]?.title || '', author: known[video]?.author || '',
        position: Math.floor(timeOf(player, state) * 1000), duration: Math.floor((player.getDuration() || 0) * 1000),
        playing: state === 1 || state === 3 ? 1 : 0,
        language: window.ytcfg?.get ? `${window.ytcfg.get('HL')},${window.ytcfg.get('GL')}` : ''
    }, listOf(video));
    const message = JSON.stringify(values);
    if (now - lastTime < (message === last ? 5000 : 900)) return;
    last = message;
    lastTime = now;
    send('now', values);
}

// The app closes in a moment.
export function backgroundLeave() {
    if (!service || resuming) return;
    try {
        lastTime = 0;
        update();
        send('leave');
    } catch (e) {
        console.error('OunceTube background play:', e);
    }
}

try {
    if (window.H5vccPlatformService && window.H5vccPlatformService.has(SERVICE)) {
        service = window.H5vccPlatformService.open(SERVICE, () => {});
        const { resume, mini } = send('start');
        if (resume) {
            resuming = { video: resume, mini: mini === '1' };
            hold();
        }
        const next = () => {
            try {
                update();
            } catch (e) {
                console.error('OunceTube background play:', e);
            }
            setTimeout(next, resuming ? 50 : 250);
        };
        next();
        // The app may be suspended right after this.
        for (const event of ['play', 'pause', 'seeking', 'seeked', 'loadedmetadata', 'canplay']) document.addEventListener(event, () => setTimeout(() => {
            landed = landed || event === 'seeked';
            lastTime = 0;
            try {
                update();
            } catch (e) {
                console.error('OunceTube background play:', e);
            }
        }, 0), true);
    }
} catch (e) {
    console.error('OunceTube background play:', e);
}
