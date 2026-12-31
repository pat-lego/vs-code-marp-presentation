"use strict";

// Read the original manifest directly, independently of coordinate or UI code.
function expectedWarning(unit, number, language) {
  const schedule = [...(unit.events || [])];
  if (unit.demo) schedule.unshift({ triggerSlide: unit.demo.triggerSlide, label: "Demo" });
  for (const [i, demo] of (unit.demos || []).entries()) {
    schedule.push({triggerSlide: demo.triggerSlide, label: i ? demo.translations?.[language]?.title || demo.title : "Demo"});
  }
  return schedule.sort((a, b) => a.triggerSlide - b.triggerSlide)
    .filter(e => e.triggerSlide >= number && e.triggerSlide <= number + 5)
    .map(({ label, triggerSlide }) => {
      if (language === "fr") {
        const translated = { Break: "Pause", Workshop: "Atelier", "Review stations": "Postes de révision",
          "Restore demo": "Démo de restauration", Demo: "Démo", "Final exam": "Examen final" }[label] || label.replace("Assignment ", "Travail ");
        if (number === triggerSlide) return translated + " maintenant";
        if (number + 1 === triggerSlide) return translated + " dans 1 diapositive";
        return translated + " dans " + (triggerSlide - number) + " diapositives";
      }
      if (number === triggerSlide) return label === "Demo" ? "Demo checkpoint" : label + " now";
      if (number + 1 === triggerSlide) return label + " in 1 slide";
      return label + " in " + (triggerSlide - number) + " slides";
    }).join("  ·  ");
}

function displayedNote(text) {
  return text.split("\n").map(line => line.replace(/^(\*{1,2})(.+)\1$/, "$2")).join("\n");
}

function expectedProgress(language, page, live, pages) {
  if (page <= live) {
    return language === "fr" ? "Diapositive " + page + " sur " + live : "Slide " + page + " of " + live;
  }
  const appendix = language === "fr"
    ? "Annexe " + (page - live) + " sur " + (pages - live)
    : "Appendix " + (page - live) + " of " + (pages - live);
  return appendix + " · p. " + page;
}

module.exports = { expectedWarning, displayedNote, expectedProgress };
