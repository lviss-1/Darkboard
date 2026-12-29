/**
 * welcome.js — the page a first install opens.
 *
 * Its one job is the button for schools at <school>.blackboard.com. Granting
 * is all that happens here: the worker hears it through permissions.onAdded
 * and does the registering and injecting, as it does for the popup.
 */

import { HOSTED_PATTERN } from './sites.js';

const hosted = document.getElementById('hosted');
const action = document.getElementById('hostedAction');
const status = document.getElementById('hostedStatus');

const access = { origins: [HOSTED_PATTERN] };

function showOn() {
  hosted.classList.add('is-on');
  action.hidden = true;
  const headline = document.createElement('strong');
  headline.textContent = 'On for every school at blackboard.com.';
  status.replaceChildren(headline, ' Open your Blackboard, or go back to the tab you had open. If a page is '
    + 'hard to read, report it from the DarkBoard icon: this is still in beta.');
}

// permissions.request has to run inside the click, before anything is awaited.
action.addEventListener('click', async () => {
  action.disabled = true;
  let granted = false;
  try {
    granted = await chrome.permissions.request(access);
  } catch (e) {
    granted = false;
  }
  action.disabled = false;

  if (granted) {
    showOn();
    status.focus();
  } else {
    status.textContent = 'Chrome didn’t allow it, so nothing changed. You can try again, or turn on just your '
      + 'school with the steps below.';
  }
});

chrome.permissions.contains(access).then((held) => {
  if (held) showOn();
}).catch(() => {});
