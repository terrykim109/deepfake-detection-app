const lessons = [
  {name:'Faces', subject:'Portrait of a smiling woman', pictures:['face.jpg','face.png'], clues:[
    ['Cheek texture', [73,31], [73,28]],
    ['Hair over the shoulder', [19,51], [19,51]]
  ]},
  {name:'Pets', subject:'Small dog on a carpet', pictures:['pet.jpg','pet.png'], clues:[
    ['Forehead tufts', [72,12], [73,12]],
    ['Cheek fur', [83,53], [81,53]]
  ]},
  {name:'Scenery', subject:'Wooded valley under a cloudy sky', pictures:['scene.jpg','scene.png'], clues:[
    ['Branches against the sky', [87,41], [87,41]],
    ['Distant treeline', [74,58], [74,58]]
  ]},
  {name:'Food & Objects', subject:'Dinner table with ridged plates', pictures:['original.jpeg','edited-subtle.png'], clues:[
    ['Rim beside the vegetables', [55,65], [56,65]],
    ['Food edges', [32,71], [29,69]]
  ]}
];
const extraFaceChecks = [
  ['Eyes and eyebrows', [59,23], [59,23]],
  ['Reflections in the eyes', [66,22], [67,22]],
  ['Forehead, smile lines, and skin marks', [60,17], [60,16]],
  ['Lips and teeth', [59,35], [59,35]],
  ['Jaw, ear, and earring', [77,35], [78,35]]
];
const additionalZoomPoints = [
  [[69,91], [66,38], [53,59]],
  [[72,58], [16,72], [24,84]],
  [[38,64], [27,78], [84,78]]
];
const inspection = [
  [
    "Compare cheek and forehead texture.",
    "Trace the edge of the hair.",
    "Compare the shadows around the eyes and eyebrows.",
    "Inspect visible highlights in the eyes.",
    "Inspect skin texture and visible marks.",
    "Trace the lip and tooth outlines.",
    "Trace the boundary between jaw, ear and hair."
  ],
  [
    "Trace a tuft from base to tip.",
    "Compare nearby patches of fur.",
    "Trace each visible paw back to the body.",
    "Follow a marking around a fold or overlap.",
    "Compare detail in nearby fur and whiskers."
  ],
  [
    "Trace branches from stem to tip.",
    "Compare nearby sections of the treeline.",
    "Compare the outlines and spacing of nearby groups.",
    "Compare shadows cast by objects you can identify.",
    "If a flat reflection is visible, match recognizable points to their reflections."
  ],
  [
    "Trace the rim and compare adjacent grooves.",
    "Follow the boundary where the food meets the plate.",
    "Trace the outline of a dish or utensil.",
    "If lettering is visible, read across the entire label.",
    "Compare where objects meet the table and where their shadows fall."
  ]
];
const sourceLinks = {"mit":["MIT Media Lab · Detect DeepFakes","https://www.media.mit.edu/projects/detect-fakes/overview/"],"farid":["Hany Farid · Lighting, shadows and reflections","https://contentauthenticity.org/blog/photo-forensics-from-lighting-shadows-and-reflections"]};
const lessonNotes = [
  [
    [
      "MIT’s examples concern face-manipulation videos and include atypical skin texture.",
      "mit"
    ],
    null,
    [
      "MIT’s video guidance suggests inspecting shadows around eyes and eyebrows.",
      "mit"
    ],
    [
      "Farid describes comparing lighting and reflection geometry. Treat this as an inspection exercise.",
      "farid"
    ],
    [
      "MIT’s video examples suggest looking at forehead texture and facial marks.",
      "mit"
    ],
    null,
    null
  ],
  [
    null,
    null,
    null,
    null,
    null
  ],
  [
    null,
    null,
    null,
    [
      "Farid describes how a cast shadow relates to the object and its light source.",
      "farid"
    ],
    [
      "Farid’s geometric test applies to a planar reflection with identifiable corresponding points.",
      "farid"
    ]
  ],
  [
    null,
    null,
    null,
    null,
    [
      "Farid illustrates how to compare a cast shadow with its object and light source.",
      "farid"
    ]
  ]
];
const verificationChecks = [
  [
    "Examine the full frame before zooming. Identify overlaps, lights, shadows, and areas in focus.",
    null
  ],
  [
    "Check a nearby edge or another part of the same pattern at the same zoom.",
    null
  ],
  [
    "Investigate the source and trace the image to its original context. When searching for copies, open matching pages and compare dates, credits and captions.",
    [
      "SIFT",
      "https://hapgood.us/2019/06/19/sift-the-four-moves/"
    ]
  ],
  [
    "Check Content Credentials if available. They can document the file’s history without establishing whether its depiction is true.",
    [
      "C2PA FAQ",
      "https://c2pa.org/faqs/"
    ]
  ]
];
const researchClaims = [
  {
    "sourceId": "dunn",
    "text": "In a controlled StyleGAN2 face study, Dunn and colleagues found that generated faces were more average than the real faces tested. UNSW reported overconfidence and cautioned against relying on older rendering artifacts."
  },
  {
    "sourceId": "unsw",
    "text": "UNSW’s account describes symmetry in the study examples. The result is not a general test for current AI faces."
  },
  {
    "sourceId": "uf",
    "text": "In controlled experiments reported by the University of Florida, observers were near chance on still-face classification, tested software performed better on stills, and people outperformed the tested video detectors."
  },
  {
    "sourceId": "kamali",
    "text": "In a preprint reporting a randomized study of 32 US government intelligence analysts in 2024, a 30-minute lesson raised mean accuracy by nine percentage points from 72%, driven by better recognition of real images."
  },
  {
    "sourceId": "gray",
    "text": "Gray and colleagues reported improved synthetic-face detection following brief training on StyleGAN3 artifacts. Long-term retention was not established."
  },
  {
    "sourceId": "asd",
    "text": "Removing embedded metadata can disrupt access to Content Credentials."
  },
  {
    "sourceId": "georgetown",
    "text": "SIFT asks readers to stop, investigate the source, find better coverage and trace material to its original context."
  }
];
lessons[0].clues.push(...extraFaceChecks);
const additionalTitles = [[],["Limb connections","Coat markings","Nearby detail"],["Repeated groups","Cast shadows","Reflections"],["Object outlines","Lettering","Contact and shadows"]];
additionalZoomPoints.forEach((points, index) => {
  const lessonIndex = index + 1;
  points.forEach((point, checkIndex) => {
    lessons[lessonIndex].clues.push([additionalTitles[lessonIndex][checkIndex], point, point]);
  });
});
