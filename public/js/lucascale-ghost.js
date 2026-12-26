(() => {
  const ghost = document.querySelector(".ghost");
  const eyes = ghost?.querySelector(".ghost-eyes");
  if (!eyes) return;

  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  const face = eyes.getBBox();
  const centerX = face.x + face.width / 2;
  const centerY = face.y + face.height / 2;
  let pointer, frame;

  function look() {
    frame = null;
    const matrix = ghost.getScreenCTM();
    if (!matrix || !pointer) return;
    // Work in SVG coordinates, independent of screen size and the entrance animation.
    const point = pointer.matrixTransform(matrix.inverse());
    const dx = point.x - centerX;
    const dy = point.y - centerY;
    const distance = Math.hypot(dx, dy, 135);
    eyes.style.translate = (13 * dx / distance) + "px " + (9 * dy / distance) + "px";
  }

  function schedule() {
    if (pointer && !frame) frame = requestAnimationFrame(look);
  }

  function rest() {
    pointer = null;
    eyes.style.removeProperty("translate");
  }

  document.addEventListener("pointermove", event => {
    if (!motion.matches || event.pointerType !== "mouse") return;
    pointer = new DOMPoint(event.clientX, event.clientY);
    schedule();
  }, {passive:true});
  ghost.addEventListener("animationend", schedule);
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, {passive:true});
  document.documentElement.addEventListener("pointerleave", rest);
  document.addEventListener("pointercancel", rest);
  window.addEventListener("blur", rest);
  window.addEventListener("pagehide", rest);
  motion.addEventListener("change", () => { if (!motion.matches) rest(); });
})();
