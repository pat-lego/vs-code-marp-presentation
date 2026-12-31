"use strict";

const assert = require("node:assert/strict");

// Read actual pixels. In the independently rendered Week 1 cover, the blue
// course code is above the title and the page number is at the lower right.
async function assertUprightCover(page) {
  const stats = await page.evaluate(() => {
    const canvas = document.querySelector("#page");
    const bounds = canvas.getBoundingClientRect();
    const centered = Math.abs(bounds.left + bounds.right - innerWidth) < 2 &&
      Math.abs(bounds.top + bounds.bottom - innerHeight) < 2;
    const fits = bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth &&
      bounds.bottom <= innerHeight && Math.abs(bounds.width / bounds.height - 16 / 9) < 0.01;
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    let blueTop = 0, blueBottom = 0, footer = 0, black = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
        // Teal agenda labels occur in both halves. Only count the navy course code.
        if (red < 100 && blue > green + 20 && blue > red + 35) {
          if (y < height / 2) blueTop++;
          else blueBottom++;
        }
        if (x > width * 0.93 && y > height * 0.9 && red < 210) footer++;
        if (red < 10 && blue < 10) black++;
      }
    }
    return { blueTop, blueBottom, footer, blackFraction: black / (width * height), centered, fits };
  });
  assert.ok(stats.blueTop > 40 && stats.blueBottom === 0 && stats.footer > 2 &&
    stats.blackFraction < 0.01 && stats.centered && stats.fits, JSON.stringify(stats));
}

module.exports = { assertUprightCover };
