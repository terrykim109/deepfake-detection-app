const lessons = [
  {
    name: 'Faces', files: ['bertoli-reference', 'bertoli-ai-polished'], subject: 'Close-up portrait', point: [69, 69],
    zones: [
      ["Skin beside the nose", [28, 56], "Look at the cheek on the left side of the photo. Watch the small pores and pink patches beside the nose.", "The cheek has small changes in color and texture, and the change into the beard is gradual.", "The AI version smooths this cheek and evens out its color while the nearby eyebrow and beard still have sharp hairs.", 1.75, "Compare nearby skin under the same light. A smooth patch with a sudden border is worth checking when the skin right beside it still shows tiny details. Makeup and retouching can also smooth skin.", 0, "One patch looks unusually smooth and has a clear border next to sharp skin or beard hairs."],
      ["Hair over the forehead", [65, 12], "Look at the dark hair along the top of the forehead, just above the circle. Watch the curl tips where they touch the skin.", "The hair ends in separate strands at different lengths where it meets the skin.", "The strand shapes shift slightly in this pair. A soft hairline can also come from camera focus.", 1.55, "Follow the hair where it meets the skin. Look closer if several hairs end at the same sharp line while the hairs beside them are clear. If the whole edge is blurry, focus may explain it.", 20, "Several strands fade or stop at the same line while nearby hair stays sharp."],
      ["Skin under the eye", [31, 40], "Look just below the eye on the left. As the photos switch, watch the fine folds and changes in color below the lashes.", "The skin can have fine folds and small changes in color across the lower eyelid.", "Compare how the under-eye skin blends into the cheek in each version.", 1.7, "Compare nearby skin under similar lighting. A smooth patch is worth checking when the detail immediately beside it stays sharp.", 8, "Fine lines and small color changes fade across one patch while the lashes beside it stay sharp."],
    ],
  },
  {
    name: 'Pets', files: ['pet.jpg', 'pet-ai-curl-v2'], subject: 'Small dog on a carpet', point: [57, 15],
    zones: [
      ["Small curl above the right eye", [73, 31], "Find the eye on the right side of the photo. Look just above it, where the white fur brushes across the brown fur.", "The original shows several separate wisps of hair above the eye.", "In the AI version, a few white hairs come together in one short curl that flicks to the right. Watch its tip as the photos switch.", 1.65, "In another pet photo, follow a few strands across a change in fur color. Check whether separate strands suddenly blend while nearby fur stays sharp. Brushing and focus can also change how fur looks.", 9, "A small group of strands merges into one smooth shape while nearby hairs remain clear."],
      ["Fur beside the nose", [51, 50], "Look at the pale fur beside the black nose. Use the nose to find the same spot in both images.", "Individual hairs and whiskers separate as they spread away from the nose.", "The fine strands change shape between the two images. If you only have one photo, a soft patch can also come from focus.", null, "Follow a whisker or small bunch of hairs across the face. Look closer if it disappears into a small blurry patch while the fur around it is clear. If the whole face is soft, the camera may be out of focus.", 0, "A small patch smears several hairs together while the fur around it stays sharp."],
      ["Chest fur below the chin", [50, 78], "Look just below the dark shadow under the chin. In the middle of the chest, find the white fur that hangs down in a point. Watch that one patch as the photos switch.", "The chest fur falls in uneven bunches, with darker gaps between some of them.", "Watch the width and shape of the center bunch just below the shadow. The shape of the white patch shifts between the photos.", 1.45, "In another pet photo, compare nearby fur at a similar distance from the camera. Look for a patch where several bunches suddenly merge while detail beside it stays clear. Soft focus can also hide fine strands.", -15, "Several bunches merge into one smooth patch with a sudden edge beside sharper fur."],
    ],
  },
  {
    name: 'Scenery', files: ['scene.jpg', 'scene-ai-polished'], subject: 'Wooded valley and cloudy sky', point: [57, 45],
    zones: [
      ["Orange treetops on the ridge", [70, 65], "Find the orange treetops along the far ridge. Watch the outline where the orange trees meet the sky.", "Treetops vary in shape, size, and spacing along the ridge.", "The orange treetops look rounder and more evenly colored in the AI version.", 1.65, "Compare groups of trees at about the same distance. Look for the same group of shapes and gaps repeated together. Haze can make distant trees look soft.", 0, "A group of trees repeats the same outline, gaps, and spacing somewhere else on the ridge."],
      ["Dark cloud above the ridge", [63, 43], "Follow the long dark band across the sky. Watch its outline when you switch images.", "Light and shadows fit the whole scene, and cloud edges change gradually.", "The recreation changes the outline of the dark cloud band above the ridge.", null, "Look for a clear mismatch, like sunlight on an object that doesn’t fit nearby shadows. Clouds can have unusual shapes, and more than one light source can explain different shadows.", 0, "An abrupt sky boundary cuts across a tree or roof, or the sky and the shadows below suggest incompatible lighting."],
      ["Brush near the bottom", [43, 88], "Look for the pale twigs among the dark green brush. Compare the gaps between the twigs.", "A twig joins a larger branch or passes behind leaves, and its visible length makes sense.", "Some of the small leaf shapes shift in the recreation. Blur and overlapping leaves can make a real twig hard to follow.", null, "Trace a twig from a thicker branch toward the tip. Look closer if it ends suddenly in clear view. Leaves or a bright patch of sky can hide a real twig.", 0, "A sharp twig ends in clear space or merges abruptly into a leaf without an overlap."],
    ],
  },
  {
    name: 'Food & Objects', files: ['original.jpeg', 'dinner-ai-polished'], subject: 'Dinner table with ridged plates', point: [51, 80],
    zones: [
      ["Food and sauce on the plates", [72, 54], "Find the dark food on the large plate at center right. Compare the shiny surface and the edge where it meets the sauce.", "The edge of the food is visible, or you can see what covers it, such as sauce or another piece of food.", "The AI version gives the food a more even shine and the sauce a cleaner outline.", 1.75, "Follow the edge where food meets the plate. If part of it disappears, check whether sauce, a shadow, or another piece of food covers it. Look closer if a clear edge ends in empty space.", 0, "The food edge blends into the plate in one small area even though nearby edges are sharp and nothing covers it."],
      ["Grooves around the front plate", [29, 77], "Find the foreground plate with the greens. Follow the short grooves along its rim as the images switch.", "The rim follows one smooth curve, with the dents changing size gradually around it.", "Small groove shapes shift in the recreation. In one photo, compare neighboring grooves and allow for glare and the curve of the plate.", null, "Follow a rim or utensil from end to end. Look for a small stretch that suddenly bends or merges while the rest stays sharp. The spacing on a curved plate can change gradually with the viewing angle.", 0, "A short set of dents suddenly bends or merges while the dents on either side stay clear."],
      ["Candle and nearby dishes", [61, 26], "Use the yellow candle as a landmark. Compare the highlights and edges on the dishes beside it.", "The glass sits on the table and its bright spots and shadow fit the nearby light.", "Use the candle to find the same dishes in both photos, then watch the bright spots along their edges.", null, "Check where a glass touches the table. Compare its shadow with shadows from nearby dishes under the same light. Glass naturally bends light and can make bright shapes.", 0, "The base looks detached from the table, or a shadow does not fit the lighting around the other dishes."],
    ],
  }
];

const get = (id) => document.getElementById(id);

function strong(text) {
  const label = document.createElement('strong');
  label.textContent = text;
  return label;
}

function sign(label, text) {
  const line = document.createElement('p');
  line.append(strong(label), ' ' + text);
  return line;
}
const figures = [...document.querySelectorAll('figure')];
const frames = figures.map((figure) => figure.querySelector('.frame'));
const next = get('next');
const animate = get('animate');
const highlight = get('highlight');
const zoomControl = get('manual-zoom');
const category = get('category');
let lesson;
let editedSide;
let clueCount;
let clueFocused = false;
let clueOffset = 0;
let revealed;
let marked;
const clueZoom = Number(zoomControl.max);
let zoom = 1;
let point = [50, 50];
let editedPoint = point;
let timer;
let clueTimer;

function path(side) {
  return 'normalized/' + lesson.files[Number(side === editedSide)] + '.png';
}

function renderZoom() {
  get('clue-help').hidden = !clueFocused || zoom <= 1 || marked;
  zoomControl.value = String(zoom);
  get('zoom-value').textContent = Math.round(zoom * 100) + '%';
  frames.forEach((frame, side) => {
    const target = side === editedSide ? editedPoint : point;
    const alternate = side === editedSide ? point : editedPoint;
    frame.style.setProperty('--zoom', zoom);
    frame.style.setProperty('--clue-offset', (clueFocused ? clueOffset : 0) + '%');
    const [x, y] = target;
    const [otherX, otherY] = alternate;
    const origin = x + '% ' + y + '%';
    frame.firstElementChild.style.transformOrigin = origin;
    const overlay = frame.querySelector('.overlay');
    overlay.style.transformOrigin = origin;
    overlay.style.transform = `translate(${(x - otherX) * zoom}%, ${(y - otherY) * zoom}%) scale(${zoom})`;
    frame.style.setProperty('--x', x + '%');
    frame.style.setProperty('--y', y + '%');
    frame.style.setProperty('--mark-x', (x + (lesson.point[0] - x) * zoom) + '%');
    frame.style.setProperty('--mark-y', (y + (lesson.point[1] - y) * zoom) + '%');
    frame.classList.toggle('marked', marked);
    frame.classList.toggle('clue-focus', clueFocused && zoom > 1);
  });
  highlight.setAttribute('aria-pressed', String(marked));
}

function renderCaptions() {
  figures.forEach((figure, side) => {
    const name = side === 0 ? 'Image A' : 'Image B';
    const type = side === editedSide ? 'AI / edited image' : 'Authentic photo (reference)';
    const button = figure.querySelector('[data-guess]');
    button.dataset.guess = String(side);
    button.textContent = name;
    button.setAttribute('aria-label', 'Guess ' + name + ' is the AI version');
    button.hidden = revealed;
    const label = figure.querySelector('figcaption span');
    label.textContent = name + ' · ' + type;
    label.hidden = !revealed;
  });
}

function stopAnimation() {
  window.clearInterval(timer);
  timer = undefined;
  frames.forEach((frame) => { frame.querySelector('.overlay').hidden = true; });
  figures[0].parentElement.classList.remove('animating');
  figures.forEach((figure) => figure.classList.remove('comparison-pane'));
  renderCaptions();
  animate.textContent = 'Animate comparison';
  get('animation-status').textContent = '';
}

function zoomAt(x, y, scale = clueZoom, focusClue = false, alternatePoint, verticalOffset = 0) {
  stopAnimation();
  zoom = scale;
  clueFocused = focusClue;
  clueOffset = verticalOffset;
  point = [x, y].map((value) => Math.min(100, Math.max(0, value)));
  editedPoint = alternatePoint ?? point;
  renderZoom();
}

function resetView() {
  get('clue').hidden = true;
  window.clearTimeout(clueTimer);
  next.disabled = false;
  stopAnimation();
  zoom = 1;
  point = [50, 50];
  editedPoint = point;
  marked = false;
  clueFocused = false;
  renderZoom();
}

function setOriginalVisible(visible) {
  stopAnimation();
  figures[1 - editedSide].hidden = !visible;
  figures[editedSide].hidden = false;
  figures[0].parentElement.classList.toggle('single', !visible);
  get('toggle-original').textContent = visible ? 'Hide original' : 'Reveal original';
  animate.disabled = !visible;
}

function startRound(index) {
  lesson = lessons[index];
  editedSide = Math.random() < 0.5 ? 0 : 1;
  clueCount = 0;
  revealed = false;
  get('quiz-question').hidden = false;
  setOriginalVisible(true);
  [...category.children].forEach((button, position) => {
    button.setAttribute('aria-pressed', String(position === index));
  });
  figures.forEach((figure, side) => {
    const frame = frames[side];
    frame.firstElementChild.src = path(side);
    frame.firstElementChild.alt = lesson.subject + (side === 0 ? ', image A' : ', image B');
    frame.querySelector('.overlay').src = path(1 - side);
  });
  get('clue').hidden = true;
  get('zones').replaceChildren();
  get('reveal').hidden = true;
  highlight.hidden = true;
  next.textContent = 'Reveal first clue';
  resetView();
}

function reveal(guess) {
  if (revealed) return;
  revealed = true;
  get('quiz-question').hidden = true;
  stopAnimation();
  const answer = editedSide === 0 ? 'Image A' : 'Image B';
  const outcome = guess === editedSide ? 'Correct' : 'Good try';
  get('result').textContent = outcome + ' · ' + answer + ' is the AI version';
  renderCaptions();
  highlight.hidden = false;
  get('reveal').hidden = false;
  get('result').focus();
}

lessons.forEach((entry, index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = entry.name;
  button.addEventListener('click', () => startRound(index));
  category.append(button);
});

frames.forEach((frame) => {
  const trigger = frame.querySelector('.clue-trigger');
  const clueCard = get('clue');
  const showClue = () => { clueCard.hidden = false; };
  const hideClue = () => { clueCard.hidden = true; };
  trigger.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') showClue();
  });
  trigger.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') hideClue();
  });
  trigger.addEventListener('focus', () => {
    if (trigger.matches(':focus-visible')) showClue();
  });
  trigger.addEventListener('blur', hideClue);
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    clueCard.hidden = !clueCard.hidden;
  });
  frame.addEventListener('click', (event) => {
    const bounds = frame.firstElementChild.getBoundingClientRect();
    zoomAt(100 * (event.clientX - bounds.left) / bounds.width,
      100 * (event.clientY - bounds.top) / bounds.height);
  });
  frame.addEventListener('keydown', (event) => {
    const direction = {ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8]}[event.key];
    if (!direction) return;
    event.preventDefault();
    const [x, y] = frames[editedSide] === frame ? editedPoint : point;
    zoomAt(x + direction[0], y + direction[1], zoom > 1 ? zoom : clueZoom);
  });
});

next.addEventListener('click', () => {
  if (clueCount === lesson.zones.length) clueCount = 0;
  const [label, position, hint, authentic, edited, scale, generalTip, verticalOffset, editSign] = lesson.zones[clueCount];
  const detail = document.createElement('p');
  detail.textContent = hint;
  get('clue-title').textContent = 'Clue ' + (clueCount + 1) + ' of ' + lesson.zones.length + ' · ' + label;
  get('clue').hidden = true;
  get('clue').classList.toggle('above-target', position[1] > 52);
  get('zones').replaceChildren(
    detail,
    sign('Looks natural:', authentic),
    sign('May be edited or AI-generated:', editSign),
    sign('What the comparison shows:', edited),
    sign('On another photo:', generalTip)
  );
  clueCount += 1;
  next.textContent = ['Reveal second clue', 'Reveal third clue', 'Replay clues'][clueCount - 1];
  const alternate = lesson.editedZonePoints?.[clueCount - 1];
  const focus = () => {
    next.disabled = false;
    zoomAt(...position, scale ?? clueZoom, true, alternate, verticalOffset);
  };
  const needsReset = zoom > 1;
  resetView();
  if (needsReset && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    next.disabled = true;
    clueTimer = window.setTimeout(focus, 1200);
  } else {
    focus();
  }
});
zoomControl.addEventListener('input', () => {
  stopAnimation();
  zoom = Number(zoomControl.value);
  clueFocused = false;
  renderZoom();
});
get('reset').addEventListener('click', resetView);
highlight.addEventListener('click', () => {
  marked = !marked;
  if (marked) zoomAt(...lesson.point);
  else renderZoom();
});
document.querySelectorAll('[data-guess]').forEach((button) => {
  button.addEventListener('click', () => reveal(Number(button.dataset.guess)));
});
get('toggle-original').addEventListener('click', () => {
  setOriginalVisible(figures[1 - editedSide].hidden);
});
animate.addEventListener('click', () => {
  if (timer !== undefined) {
    stopAnimation();
    return;
  }
  const figure = figures[editedSide];
  const overlay = frames[editedSide].querySelector('.overlay');
  const status = get('animation-status');
  figure.querySelector('figcaption').append(status);
  figure.classList.add('comparison-pane');
  figure.parentElement.classList.add('animating');
  animate.textContent = 'Stop comparison';
  status.textContent = 'AI-edited';
  let switches = 0;
  timer = window.setInterval(() => {
    if (switches === 6) {
      stopAnimation();
      return;
    }
    overlay.hidden = switches % 2 !== 0;
    status.textContent = overlay.hidden ? 'AI-edited' : 'Original';
    switches += 1;
  }, 900);
});

startRound(0);
