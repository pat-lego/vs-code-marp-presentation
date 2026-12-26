"use strict";

// Read the original manifest directly, independently of coordinate or UI code.
function expectedWarning(unit, number) {
  const schedule = [...(unit.events || [])];
  if (unit.demo) schedule.unshift({ triggerSlide: unit.demo.triggerSlide, label: "Demo" });
  return schedule.sort((a, b) => a.triggerSlide - b.triggerSlide)
    .filter(e => e.triggerSlide >= number && e.triggerSlide <= number + 5)
    .map(({ label, triggerSlide }) => {
      if (number === triggerSlide) return label === "Demo" ? "Demo checkpoint" : label + " now";
      if (number + 1 === triggerSlide) return label + " in 1 slide";
      return label + " in " + (triggerSlide - number) + " slides";
    }).join("  ·  ");
}

module.exports = { expectedWarning };
