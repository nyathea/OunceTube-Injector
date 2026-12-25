// The player without related videos: its controls go to the bottom, as far from
// the edge as the title is from the top. YouTube shows a missing list as loading,
// so that goes too.
import { configRead } from '../config.js';

const css = `
.ouncetube-no-related ytlr-watch-default [idomkey="controls"] {
  margin-top: 6rem !important;
}

.ouncetube-no-related ytlr-watch-default ytlr-pivot {
  display: none !important;
}
`;

let style = null;

// The queue would be in the list too.
export function relatedVideosHidden() {
  return configRead('hideRelatedVideosPlayer') && !window.queuedVideos?.videos.length;
}

export function updateRelatedVideos() {
  const hide = relatedVideosHidden();
  if (hide && !style) {
    // Cobalt ignores text added to a style element that is in use, and the page
    // allows only those with its nonce.
    const nonce = document.querySelector('style[nonce]')?.getAttribute('nonce');
    if (nonce) {
      style = document.createElement('style');
      style.setAttribute('nonce', nonce);
      style.textContent = css;
      document.head.appendChild(style);
    }
  }
  // Not on the body, YouTube replaces its classes.
  document.documentElement.classList.toggle('ouncetube-no-related', hide);
}

// Before the video's data is there, for the player's loading view.
window.addEventListener('hashchange', updateRelatedVideos);
