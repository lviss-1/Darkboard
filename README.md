# DarkBoard

Dark mode for Blackboard Ultra. Install it once and every page is dark from the first frame.

<img width="1280" height="800" alt="DarkBoard on Iona's Blackboard" src="https://github.com/user-attachments/assets/53db7d69-ec29-4e1e-8554-7d96f5aa702f" />

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/blackboard-dark-mode-dark/ogkjalalkednannikfgjhcnmgcepkeip)** · 100+ users

## Why

Blackboard Ultra has no dark mode and no way to add one. Staring at a white page for hours is rough on your eyes, especially at night, which is when most of us are on it. So I fixed it for myself and put it up for everyone else.

## What was hard

Theming a page you don't control is a few separate problems, and "write some dark CSS" is the easy one.

- **The white flash.** Extensions that theme after the page paints flash white first. DarkBoard injects its CSS at `document_start` and stamps `[data-bb-dark]` on `<html>` before the first paint.
- **React undoing my work.** Blackboard re-renders as you navigate and strips what I add. A `MutationObserver` puts the theme back whenever that happens.
- **Tabs disagreeing.** Toggle dark mode in one tab and the rest should follow. The preference lives in `chrome.storage.local`, and every Blackboard tab and iframe follows it there, so nothing polls and nothing has to be told. The background worker that keeps track of enabled schools gets shut down after about 30 seconds idle, so it rebuilds its state when it wakes.
- **Iframes.** A lot of Blackboard lives in iframes that ignore the parent page's styles. `all_frames: true` runs the content script in every one.

There's also a grade colorizer that turns grades green, yellow or red. CSS can't do arithmetic, so the content script computes the percentage and sets a `data-grade-status` attribute for the stylesheet to key off. It's the smallest feature and my favorite.

## Switching it off

One switch in the popup covers every Blackboard tab, and Alt+Shift+D does the same without opening it. You can also pause dark mode on one site and leave the rest dark.

It doesn't have to be on all day either. Set the hours you want, or have it match your computer. Switch it by hand in between and it stays that way until the next change. There are three themes: the standard one, true black for OLED screens, and a softer dark grey.

## Course cards

Every card on your course list gets a "Due" section with anything overdue and everything due in the next two weeks. It starts closed, the header tells you how much is due and whether anything is late, and each course remembers whether you opened it. Every item links straight to the assignment.

You can also show each course's overall grade on its card. It's off unless you turn on **Course grades** in the popup, and while it's off DarkBoard doesn't read your grades at all.

The same list is in the popup, from any tab, and the toolbar button shows how much is due. The popup asks your Blackboard each time you open it, so nothing about your assignments is stored.

It uses the same Blackboard endpoints Ultra's own pages call, with the session you're already signed in with, and caches the results in the tab for ten minutes. Nothing is sent anywhere else. It works with dark mode on or off.

## Other schools (beta)

Iona (`online.iona.edu`) works out of the box. If your school is at `yourschool.blackboard.com`, press the button on the page that opens when you install DarkBoard, and Chrome asks for access to blackboard.com. For any other address, open your Blackboard, click the DarkBoard icon and choose **Enable on this school**. Chrome asks for access to that one site and nothing else.

I built and tested the theme on Iona's Blackboard, so other schools start with a neutral indigo accent and take their own color from the logo on their Blackboard once DarkBoard finds it. You can switch back to indigo in the popup. If something is hard to read, [open an issue](https://github.com/lviss-1/Darkboard/issues/new?template=school-report.md) or use the **Report a problem** link in the popup.

## Install from source

```
git clone https://github.com/lviss-1/Darkboard
```

Then go to `chrome://extensions`, turn on Developer Mode, click **Load unpacked** and pick the cloned folder.

## Stack

Manifest V3, vanilla JavaScript, CSS custom properties, a background service worker, `chrome.storage.local`. No frameworks, no build step.
