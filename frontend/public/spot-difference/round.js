const lessons = [
  {
    name: 'Faces', files: ['bertoli-reference', 'bertoli-edit'], subject: 'Close-up portrait', point: [69, 69],
    zones: [
      ["Brows & hairline · Edges", [79, 16], "Trace the eyebrow toward the hairline and look where the hair meets the forehead.", "Look for brow hairs and stray strands that taper or overlap the skin naturally.", "Look for several hairs that blur together at one sharp boundary. Focus and motion can hide strands too."],
      ["Cheeks & forehead · Skin texture", [63, 51], "Compare the cheeks and forehead. Can you still see pores and tiny skin details?", "In sharp skin, look for pores, small color changes, and uneven texture.", "Look for a smooth or waxy patch where pores fade while nearby details stay sharp. Soft light or ordinary retouching can also smooth skin."],
      ["Left & right eyes · Reflections", [49, 36], "Compare the eyelids and the bright spots in both eyes.", "Look for clear eyelid edges and bright spots that fit the same light source.", "Look for a soft eyelid edge or a reflection that does not fit the lighting. Gaze angle and multiple lights can change the reflections.", 1.3],
    ],
  },
  {
    name: 'Pets', files: ['pet.jpg', 'pet.png'], subject: 'Small dog on a carpet', point: [57, 15], editedZonePoints: [[62.5, 21], [51, 50], [75, 52]],
    zones: [
      ["Top coat & ears · Fur patterns", [61, 21], "Follow the white tufts at the top and the darker fur near the ears.", "Look for strands that overlap and change direction around ears and tufts.", "Look for nearly identical tufts with matching bends, tips, and stray hairs. Groomed curls can look similar."],
      ["Face, eyes & muzzle · Fur detail", [51, 50], "Compare the fine fur beside the eyes and around the nose.", "In areas in focus, look for whiskers and fine fur strands that separate around the nose and eyes.", "Look for a small smear where individual strands disappear while nearby fur remains sharp."],
      ["Ear outline · Sudden changes in blur", [78, 52], "Find the dark hanging ear on the right side of the photo. Follow its lower edge where it meets the lighter fur. Compare short stretches of that same edge.", "Where the ear is in focus, tiny hairs break up the outline. The edge can soften as the ear curves away from the camera.", "Look closer if one short stretch turns into a smooth cutout or smear while the fur just beside it stays sharp. A change in depth or motion can also explain a soft edge."],
    ],
  },
  {
    name: 'Scenery', files: ['scene.jpg', 'scene.png'], subject: 'Wooded valley and cloudy sky', point: [57, 45],
    zones: [
      ["Sky, clouds & branches · Edges", [79, 42], "Follow the dark cloud toward the thin branches at the right edge.", "Look for branches that taper or overlap the sky and highlights that fit the rest of the scene.", "Look for a sharp break in a branch or a sky transition that cuts through nearby detail. Bright sky can hide real twigs."],
      ["Hillside & treeline · Distant detail", [68, 69], "Follow the crowns along the far ridge. Check how clearly you can see gaps between trees.", "Look for natural variation in the shapes and gaps between tree crowns that are in focus.", "Look for a patch of clumped foliage or tree groups with nearly identical crowns and gaps. Distance and haze can soften detail."],
      ["Foreground & lower brush · Texture", [43, 88], "Look at where the lower brush meets the darker ground and compare the small leaves.", "Look for distinct twigs or leaves in the foreground and trace where plants meet the ground.", "Look for stems that merge or stop abruptly in clear view, or a small blur patch surrounded by sharp brush."],
    ],
  },
  {
    name: 'Food & Objects', files: ['original.jpeg', 'edited-subtle.png'], subject: 'Dinner table with ridged plates', point: [51, 80], editedZonePoints: [[29, 77], [55, 51.5], [61, 26]],
    zones: [
      ["Utensils & plate rims · Edges", [29, 77], "Follow the fork beside the foreground plate and the grooves along the rim.", "Follow rims and utensils through gradual changes in spacing or shape as they curve away.", "Look for a few ridges or utensil edges that suddenly fuse, kink, or change spacing while neighboring detail stays clear."],
      ["Center plates · Food texture", [58, 55], "Compare the food surfaces, the sauce, and the edges where the food meets the plates.", "Look for variation in crumbs, sauce, and edges where the food touches the plate.", "Look for a localized glossy or smooth patch where small details disappear. Sauce and shallow focus can cause this too."],
      ["Glasses & candle · Light", [61, 26], "Look at the candle and the drinking glasses around the middle of the table.", "Check where glasses and dishes touch the table and whether nearby reflections and shadows fit the light.", "Look for a base that appears to float or a highlight that conflicts with nearby lighting. Curved glass can bend lines and make bright shapes."],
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
    const eyeOffset = clueFocused && zoom === 1.3 ? 14 : 0;
    frame.style.setProperty('--eye-offset', eyeOffset + '%');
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

function zoomAt(x, y, scale = clueZoom, focusClue = false, alternatePoint) {
  stopAnimation();
  zoom = scale;
  clueFocused = focusClue;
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
  const [label, position, hint, authentic, edited, scale = clueZoom] = lesson.zones[clueCount];
  const detail = document.createElement('p');
  detail.textContent = hint;
  get('clue-title').textContent = 'Clue ' + (clueCount + 1) + ' of ' + lesson.zones.length + ' · ' + label;
  get('clue').hidden = true;
  get('clue').classList.toggle('above-target', position[1] > 52);
  get('zones').replaceChildren(
    detail,
    sign('Authentic photo sign:', authentic),
    sign('AI / edited image sign:', edited)
  );
  clueCount += 1;
  next.textContent = ['Reveal second clue', 'Reveal third clue', 'Replay clues'][clueCount - 1];
  const alternate = lesson.editedZonePoints?.[clueCount - 1];
  const focus = () => {
    next.disabled = false;
    zoomAt(...position, scale, true, alternate);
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
