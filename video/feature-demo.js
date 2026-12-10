function makeDemoTimeline(root) {
  const timeline = gsap.timeline({ paused: true });
  timeline.to({}, { duration: Number(root.dataset.duration) }, 0);

  for (const scene of root.querySelectorAll('.scene')) {
    const start = Number(scene.dataset.start);
    const typed = scene.querySelector('[data-type]');
    if (typed) {
      const sentence = Array.from(typed.dataset.type);
      const cursor = { count: 0 };
      timeline.to(cursor, {
        count: sentence.length, duration: 2.6, ease: 'none',
        onUpdate: () => { typed.textContent = sentence.slice(0, Math.floor(cursor.count)).join(''); },
      }, start + 0.22);
    }
    for (const element of scene.querySelectorAll('[data-reveal]')) {
      timeline.fromTo(element, { autoAlpha: 0, x: 12 },
        { autoAlpha: 1, x: 0, duration: 0.22, ease: 'power1.out' }, start + Number(element.dataset.reveal));
    }
  }
  return timeline;
}
