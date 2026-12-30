"use strict";
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");

// AppKit coordinates start at the bottom left. Chromium uses the top left.
function screens() {
  const script = `ObjC.import("AppKit");
    const list = [], displays = $.NSScreen.screens;
    const top = displays.objectAtIndex(0).frame.size.height;
    for (let i = 0; i < displays.count; i++) {
      const s = displays.objectAtIndex(i).visibleFrame;
      list.push({left:s.origin.x, top:top-s.origin.y-s.size.height,
        width:s.size.width, height:s.size.height});
    }
    JSON.stringify(list)`;
  const result = JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script], {encoding:"utf8"}));
  assert.ok(result.length >= 2, "Two separate Mac displays are required.");
  return result;
}

async function geometry(page) {
  return page.evaluate(() => ({x: screenX, y: screenY, w: outerWidth, h: outerHeight,
    left: screen.availLeft, top: screen.availTop, width: screen.width, height: screen.height}));
}

async function position(page, display, pid) {
  const script = `on run argv
    set processId to (item 1 of argv) as integer
    set xpos to (item 2 of argv) as integer
    set ypos to (item 3 of argv) as integer
    set wide to (item 4 of argv) as integer
    set high to (item 5 of argv) as integer
    tell application "System Events"
      tell first application process whose unix id is processId
        set titles to name of windows
        repeat with w in windows
          if name of w contains "Student PDF:" then
            set position of w to {xpos, ypos}
            set size of w to {wide, high}
            return titles
          end if
        end repeat
        error "Could not locate student window in " & (titles as string)
      end tell
    end tell
  end run`;
  console.log("WINDOWS", execFileSync("osascript",["-e",script, String(pid),
    String(display.left+10),String(display.top+10),String(display.width-20),String(display.height-20)],
    {encoding:"utf8",timeout:15000}).trim());
  await page.waitForFunction(target => Math.abs(screenX - target.left) <= 32 &&
    Math.abs(outerWidth - target.width) <= 32, display, { timeout: 10000 });
  console.log("BOUNDS",JSON.stringify(await geometry(page)));
}

async function separate(page, session, until, findFrame, pid) {
  const displays = screens();
  if (session.student.page() !== page) {
    const projector = session.student.page();
    const bounds = await geometry(projector);
    if (Math.abs(bounds.x - displays[1].left) > 32) await position(projector, displays[1], pid);
    console.log("REUSED", JSON.stringify(await geometry(projector)));
    return { ...session, projector };
  }
  const before = new Set(page.context().pages());
  await page.bringToFront();
  await page.getByText("Detach test PDF",{exact:true}).first().click();
  const projector = await until("new VS Code window",()=>page.context().pages().find(p=>!before.has(p) && !p.isClosed()));
  const student = await findFrame(projector,"#viewer canvas#page");
  await student.waitForFunction(()=>document.querySelector("#page").dataset.page==="1");
  console.log("INITIAL", JSON.stringify(await geometry(page)),JSON.stringify(await geometry(projector)));
  await position(projector,displays[1], pid);
  await page.bringToFront();
  return { ...session, student, projector };
}
// Check both windows after each action, including when the terminal opens.
async function verifyDisplays(page, projector, student, slide) {
  assert.notEqual(projector, page);
  assert.equal(student.page(), projector);
  const instructor = await geometry(page);
  const audience = await geometry(projector);
  assert.ok(instructor.left !== audience.left || instructor.top !== audience.top,
    "Both windows are on the same display");
  for (const win of [instructor, audience]) {
    assert.ok(win.x >= win.left && win.x + win.w <= win.left + win.width);
    assert.ok(win.y >= win.top && win.y + win.h <= win.top + win.height);
  }
  assert.equal(await projector.locator(".xterm:visible").count(), 0);
  assert.equal(await projector.getByRole("tab", { name: "Instructor Notes" }).count(), 0);
  for (const frame of projector.frames()) {
    assert.equal(await frame.locator("#demo-content, #note").count(), 0);
  }
  assert.equal(await student.locator("#page").getAttribute("data-page"), String(slide));
  assert.ok(await student.locator("#page").isVisible());
  assert.equal(await student.textContent("#error"), "");
  return { instructor, audience };
}

module.exports = { separate, verifyDisplays };
